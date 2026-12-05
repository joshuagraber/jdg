import { randomUUID } from 'node:crypto'
import { LocalFileStorage } from '@mjackson/file-storage/local'
import { type FileUpload, parseFormData } from '@mjackson/form-data-parser'
import { MaxFileSizeExceededError } from '@mjackson/multipart-parser'
import { data } from 'react-router'
import { prisma } from '#app/utils/db.server.ts'
import { getPostVideoSource } from '#app/utils/misc.tsx'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import {
	deleteObject,
	getSignedUploadUrl,
	IMMUTABLE_CACHE_CONTROL,
} from '#app/utils/s3.server.ts'
import { type Route } from './+types/videos.create'
import { uploadId } from './__upload-id.server'

const MAX_VIDEO_UPLOAD_SIZE = 500 * 1024 * 1024
const videoStorage = new LocalFileStorage('.uploads/post-videos')

class UnsupportedVideoError extends Error {
	constructor() {
		super('Unsupported video format. Use MP4, WebM, or QuickTime video.')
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

export async function action({ request }: Route.ActionArgs) {
	const userId = await requireUserWithRole(request, 'admin')
	const id = uploadId(request, userId, 'video')
	if (id && (await prisma.postVideo.findUnique({ where: { id } }))) {
		return getPostVideoSource(id, { relative: true })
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
				{ error: 'Video is too large to upload (500MB maximum)' },
				{ status: 413 },
			)
		}
		return data({ error: 'Unable to read video upload' }, { status: 400 })
	}

	const file = formData.get('file') as File | null
	const altText = formData.get('altText') as string | null
	const title = formData.get('title') as string | null
	if (!(file instanceof File && file.size)) {
		await removeTemporaryFiles()
		return data({ error: 'File is required' }, { status: 400 })
	}

	let key: string | null = null
	let storageAttempted = false
	let video: { id: string } | null = null
	try {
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

		video = await prisma.postVideo.create({
			data: {
				...(id ? { id } : {}),
				s3Key: key,
				contentType: videoType.type,
				altText: altText?.trim() || null,
				title: title?.trim() || null,
			},
		})
		return getPostVideoSource(video.id, { relative: true })
	} catch (error) {
		if (error instanceof UnsupportedVideoError) {
			return data({ error: error.message }, { status: 415 })
		}
		if (id) {
			let existing
			try {
				existing = await prisma.postVideo.findUnique({ where: { id } })
			} catch {
				key = null // The insert may have committed; preserve the candidate object.
				return data(
					{ error: 'Upload status is unknown. Retry to check it.' },
					{ status: 503 },
				)
			}
			if (existing) {
				if (existing.s3Key === key) key = null
				return getPostVideoSource(id, { relative: true })
			}
		}
		return data({ error: 'Error uploading video' }, { status: 500 })
	} finally {
		await removeTemporaryFiles()
		if (key && storageAttempted && !video) {
			await deleteObject(key).catch(() => undefined)
		}
	}
}
