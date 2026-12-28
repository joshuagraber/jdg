import { randomUUID } from 'node:crypto'
import { LocalFileStorage } from '@mjackson/file-storage/local'
import { type FileUpload, parseFormData } from '@mjackson/form-data-parser'
import { MaxFileSizeExceededError } from '@mjackson/multipart-parser'
import { data } from 'react-router'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server'
import {
	getImageDimensions,
	processPostImage,
} from '#app/utils/image-processing.server.ts'
import { getPostImageSource } from '#app/utils/misc.tsx'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import {
	deleteObject,
	getSignedUploadUrl,
	IMMUTABLE_CACHE_CONTROL,
} from '#app/utils/s3.server.ts'
import { type Route } from './+types/images.create'
import { uploadId } from './__upload-id.server'

const MAX_RAW_UPLOAD_SIZE = 1024 * 1024 * 75 // 75MB
const MAX_PROCESSED_IMAGE_SIZE = 1024 * 1024 * 10 // 10MB
const fileStorage = new LocalFileStorage('.uploads/post-images')

class ProcessedImageTooLargeError extends Error {
	constructor() {
		super('Processed image is too large')
	}
}

export { rejectResourceRead as loader } from './__post-only.server'

export async function action({ request }: Route.ActionArgs) {
	const userId = await requireUserWithRole(request, 'admin')
	const id = uploadId(request, userId, 'image')
	if (id) {
		const existing = await prisma.postImage.findUnique({ where: { id } })
		if (existing)
			return (
				getPostImageSource(id, { s3Key: existing.s3Key }) ??
				`/resources/post-images/${id}`
			)
	}
	const temporaryKeys: string[] = []
	const removeTemporaryFiles = async () => {
		await Promise.all(
			temporaryKeys.map((key) =>
				fileStorage.remove(key).catch(() => undefined),
			),
		)
	}

	const uploadHandler = async (fileUpload: FileUpload) => {
		const storageKey = `post-image-${randomUUID()}-${fileUpload.name}`

		if (fileUpload.fieldName === 'file') {
			temporaryKeys.push(storageKey)
			const inputBuffer = Buffer.from(await fileUpload.arrayBuffer())
			const processedImage = await processPostImage(
				inputBuffer,
				fileUpload.name,
			)
			if (processedImage.buffer.byteLength > MAX_PROCESSED_IMAGE_SIZE) {
				throw new ProcessedImageTooLargeError()
			}

			const processedFile = new File(
				[processedImage.buffer],
				processedImage.fileName,
				{
					type: processedImage.contentType,
				},
			)

			await fileStorage.set(storageKey, processedFile)
			return fileStorage.get(storageKey)
		}
	}

	let formData: FormData
	try {
		formData = await parseFormData(
			request,
			{
				maxFileSize: MAX_RAW_UPLOAD_SIZE,
			},
			uploadHandler,
		)
	} catch (error) {
		await removeTemporaryFiles()
		if (error instanceof MaxFileSizeExceededError) {
			return data(
				{ error: i18n._('Image upload is too large to process') },
				{ status: 413 },
			)
		}
		if (error instanceof ProcessedImageTooLargeError) {
			return data(
				{ error: i18n._('Image is still too large after processing') },
				{ status: 413 },
			)
		}
		return data({ error: i18n._('Error processing image') }, { status: 400 })
	}

	const file = formData.get('file') as File | null
	const altText = formData.get('altText') as string | null
	const title = formData.get('title') as string | null

	if (!(file instanceof File && file.size)) {
		await removeTemporaryFiles()
		return data({ error: i18n._('No file to upload') }, { status: 400 })
	}
	const normalizedAltText = altText?.trim() || null

	let key: string | null = null
	let image: { id: string; s3Key: string } | null = null
	try {
		key = `images/${randomUUID()}-${file.name}`
		const uploadUrl = await getSignedUploadUrl(key, file.type)

		// Determine dimensions of the processed WebP file we will upload.
		const arrayBuf = await file.arrayBuffer()
		const { width, height } = await getImageDimensions(Buffer.from(arrayBuf))

		const uploadResponse = await fetch(uploadUrl, {
			method: 'PUT',
			body: file,
			headers: {
				'Content-Type': file.type,
				'Cache-Control': IMMUTABLE_CACHE_CONTROL,
			},
		})
		if (!uploadResponse.ok) {
			throw new Error(`Image storage upload failed (${uploadResponse.status})`)
		}

		image = await prisma.postImage.create({
			data: {
				...(id ? { id } : {}),
				s3Key: key,
				contentType: file.type,
				altText: normalizedAltText,
				title,
				width: width ?? null,
				height: height ?? null,
			},
		})

		return (
			getPostImageSource(image.id, { s3Key: image.s3Key }) ??
			getPostImageSource(image.id, { relative: true }) ??
			`/resources/post-images/${image.id}`
		)
	} catch {
		if (id) {
			let existing
			try {
				existing = await prisma.postImage.findUnique({ where: { id } })
			} catch {
				// The insert may have committed; keep the object until its outcome is known.
				return data(
					{ error: i18n._('Upload status is unknown. Retry to check it.') },
					{ status: 503 },
				)
			}
			if (key && existing?.s3Key !== key)
				await deleteObject(key).catch(() => undefined)
			if (existing)
				return (
					getPostImageSource(id, { s3Key: existing.s3Key }) ??
					`/resources/post-images/${id}`
				)
		}
		if (key && !id) await deleteObject(key).catch(() => undefined)
		return data({ error: i18n._('Error uploading image') }, { status: 500 })
	} finally {
		await removeTemporaryFiles()
	}
}
