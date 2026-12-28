import { randomUUID } from 'node:crypto'
import { LocalFileStorage } from '@mjackson/file-storage/local'
import { type FileUpload, parseFormData } from '@mjackson/form-data-parser'
import { MaxFileSizeExceededError } from '@mjackson/multipart-parser'
import { data } from 'react-router'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server.ts'
import { getPostVideoSource } from '#app/utils/misc.tsx'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import {
	deleteObject,
	getSignedUploadUrl,
	IMMUTABLE_CACHE_CONTROL,
} from '#app/utils/s3.server.ts'
import {
	getPostVideoCaptionsSource,
	MAX_CAPTION_UPLOAD_SIZE,
	readWebVtt,
	WebVttError,
} from '#app/utils/webvtt.ts'
import { type Route } from './+types/videos.create'
import { uploadId } from './__upload-id.server'

const MAX_VIDEO_UPLOAD_SIZE = 500 * 1024 * 1024
const videoStorage = new LocalFileStorage('.uploads/post-videos')
const videoSelect = {
	id: true,
	s3Key: true,
	captions: { select: { language: true } },
} as const

function uploadResult(video: {
	id: string
	captions?: { language: string } | null
}) {
	const url = getPostVideoSource(video.id, { relative: true })
	return video.captions
		? {
				url,
				captionsUrl: getPostVideoCaptionsSource(video.id),
				captionsLanguage: video.captions.language,
			}
		: url
}

function captionsLanguageFor(value: FormDataEntryValue | null) {
	try {
		if (typeof value === 'string' && value.length <= 100) {
			const [language] = Intl.getCanonicalLocales(value)
			if (language) return language
		}
		if (value === null) return 'en'
	} catch {
		// Invalid BCP 47 language tag.
	}
	throw new WebVttError(i18n._('Choose a valid language for the captions.'))
}

async function readCaptionPart(upload: FileUpload) {
	const chunks: Uint8Array<ArrayBuffer>[] = []
	let size = 0
	const reader = upload.stream().getReader()
	try {
		for (;;) {
			const { value, done } = await reader.read()
			if (done) break
			// Keep one extra byte so validation can reject an oversized caption after
			// the multipart parser has finished all file handlers.
			const remaining = MAX_CAPTION_UPLOAD_SIZE + 1 - size
			if (remaining && value.byteLength) {
				const chunk = new Uint8Array(value.subarray(0, remaining))
				chunks.push(chunk)
				size += chunk.byteLength
			}
		}
	} finally {
		reader.releaseLock()
	}
	return new File(chunks, upload.name, { type: upload.type })
}

class UnsupportedVideoError extends Error {
	constructor() {
		super(
			i18n._('Unsupported video format. Use MP4, WebM, or QuickTime video.'),
		)
	}
}

function videoTypeFor(file: File, header: Uint8Array) {
	const type = file.type.toLowerCase()
	const isFtyp =
		header.length >= 8 && String.fromCharCode(...header.slice(4, 8)) === 'ftyp'
	const isWebm =
		header.length >= 4 &&
		header[0] === 0x1a &&
		header[1] === 0x45 &&
		header[2] === 0xdf &&
		header[3] === 0xa3
	if (type === 'video/mp4' && isFtyp) return { type, extension: '.mp4' }
	if (type === 'video/quicktime' && isFtyp) return { type, extension: '.mov' }
	if (type === 'video/webm' && isWebm) return { type, extension: '.webm' }
	throw new UnsupportedVideoError()
}

export { rejectResourceRead as loader } from './__post-only.server'

export async function action({ request }: Route.ActionArgs) {
	const userId = await requireUserWithRole(request, 'admin')
	const id = uploadId(request, userId, 'video')
	if (id) {
		const existing = await prisma.postVideo.findUnique({
			where: { id },
			select: videoSelect,
		})
		if (existing) return uploadResult(existing)
	}
	const temporaryKeys: string[] = []
	const removeTemporaryFiles = async () => {
		await Promise.all(
			temporaryKeys.map((key) =>
				videoStorage.remove(key).catch(() => undefined),
			),
		)
	}
	let formData: FormData
	try {
		const uploadHandler = async (fileUpload: FileUpload) => {
			if (fileUpload.fieldName === 'captions')
				return readCaptionPart(fileUpload)
			if (fileUpload.fieldName !== 'file') return
			const temporaryKey = `video-${randomUUID()}`
			temporaryKeys.push(temporaryKey)
			await videoStorage.set(temporaryKey, fileUpload)
			return videoStorage.get(temporaryKey)
		}
		formData = await parseFormData(
			request,
			{ maxFileSize: MAX_VIDEO_UPLOAD_SIZE },
			uploadHandler,
		)
	} catch (error) {
		await removeTemporaryFiles()
		if (error instanceof MaxFileSizeExceededError) {
			return data(
				{ error: i18n._('Video is too large to upload (500MB maximum)') },
				{ status: 413 },
			)
		}
		return data(
			{ error: i18n._('Unable to read video upload') },
			{ status: 400 },
		)
	}

	const file = formData.get('file') as File | null
	const altText = formData.get('altText')
	const title = formData.get('title')
	if (!(file instanceof File && file.size)) {
		await removeTemporaryFiles()
		return data({ error: i18n._('File is required') }, { status: 400 })
	}

	let key: string | null = null
	let storageAttempted = false
	let committed = false
	try {
		const captionFiles = formData.getAll('captions')
		const captionFile = captionFiles[0]
		if (
			captionFiles.length > 1 ||
			(captionFile !== undefined && !(captionFile instanceof File))
		) {
			throw new WebVttError(i18n._('Choose one WebVTT captions file.'))
		}
		const captions = captionFile
			? {
					language: captionsLanguageFor(formData.get('captionsLanguage')),
					vtt: await readWebVtt(captionFile),
				}
			: undefined
		const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
		const videoType = videoTypeFor(file, header)
		key = `videos/${randomUUID()}${videoType.extension}`
		const uploadUrl = await getSignedUploadUrl(key, videoType.type)
		storageAttempted = true
		const uploadResponse = await fetch(uploadUrl, {
			method: 'PUT',
			body: file,
			headers: {
				'Content-Type': videoType.type,
				'Cache-Control': IMMUTABLE_CACHE_CONTROL,
			},
		})
		if (!uploadResponse.ok) {
			throw new Error(`Video storage upload failed (${uploadResponse.status})`)
		}

		const video = await prisma.postVideo.create({
			data: {
				...(id ? { id } : {}),
				s3Key: key,
				contentType: videoType.type,
				altText: typeof altText === 'string' ? altText.trim() || null : null,
				title: typeof title === 'string' ? title.trim() || null : null,
				...(captions && { captions: { create: captions } }),
			},
			select: videoSelect,
		})
		committed = true
		return uploadResult(video)
	} catch (error) {
		if (error instanceof UnsupportedVideoError) {
			return data({ error: error.message }, { status: 415 })
		}
		if (error instanceof WebVttError) {
			return data({ error: error.message }, { status: error.status })
		}
		if (id) {
			let existing
			try {
				existing = await prisma.postVideo.findUnique({
					where: { id },
					select: videoSelect,
				})
			} catch {
				key = null // The insert may have committed; preserve the candidate object.
				return data(
					{ error: i18n._('Upload status is unknown. Retry to check it.') },
					{ status: 503 },
				)
			}
			if (existing) {
				if (existing.s3Key === key) key = null
				return uploadResult(existing)
			}
		}
		return data({ error: i18n._('Error uploading video') }, { status: 500 })
	} finally {
		await removeTemporaryFiles()
		if (key && storageAttempted && !committed) {
			await deleteObject(key).catch(() => undefined)
		}
	}
}
