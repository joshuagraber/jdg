import { i18n } from '#app/i18n/index.ts'
const IMAGE_TIMEOUT = 1000 * 120
const VIDEO_TIMEOUT = 1000 * 60 * 30
const uploadKeys = new WeakMap<File, Map<string, string>>()
const captionKeys = new WeakMap<File, string>()

export type CaptionedVideoUpload = {
	url: string
	captionsUrl: string
	captionsLanguage: string
}

function captionKey(file: File) {
	let key = captionKeys.get(file)
	if (!key) {
		key = crypto.randomUUID()
		captionKeys.set(file, key)
	}
	return key
}

/**
 * Upload an image without revalidating the editor route. The editor needs the
 * response body (and the error body) directly, so a regular fetch is a better
 * fit than polling a fetcher for stale data.
 */
export function useFileUploader({
	uploadTimeout,
	path,
	mediaType = 'image',
}: {
	uploadTimeout?: number
	path: string
	mediaType?: 'image' | 'video'
}) {
	function upload(file: File, altText: string, title?: string): Promise<string>
	function upload(
		file: File,
		altText: string,
		title?: string,
		captions?: File,
		captionsLanguage?: string,
	): Promise<string | CaptionedVideoUpload>
	async function upload(
		file: File,
		altText: string,
		title?: string,
		captions?: File,
		captionsLanguage?: string,
	) {
		let keys = uploadKeys.get(file)
		if (!keys) {
			keys = new Map()
			uploadKeys.set(file, keys)
		}
		const identity = JSON.stringify([
			path,
			altText,
			title ?? '',
			captions && captionKey(captions),
			captionsLanguage,
		])
		let uploadKey = keys.get(identity)
		if (!uploadKey) {
			uploadKey = crypto.randomUUID()
			keys.set(identity, uploadKey)
		}
		const formData = new FormData()
		formData.append('file', file)
		formData.append('altText', altText)
		if (title) formData.append('title', title)
		if (captions) {
			formData.append('captions', captions)
			if (captionsLanguage)
				formData.append('captionsLanguage', captionsLanguage)
		}

		const controller = new AbortController()
		const timeout = setTimeout(
			() => controller.abort(),
			uploadTimeout ?? (mediaType === 'video' ? VIDEO_TIMEOUT : IMAGE_TIMEOUT),
		)
		try {
			const response = await fetch(path, {
				method: 'POST',
				headers: { 'Idempotency-Key': uploadKey },
				body: formData,
				signal: controller.signal,
			})
			const rawBody = await response.text()
			let payload: unknown = rawBody
			try {
				payload = JSON.parse(rawBody)
			} catch {
				// Resource actions may return a plain text body in some adapters.
			}
			if (!response.ok) {
				const message =
					typeof payload === 'object' &&
					payload !== null &&
					'error' in payload &&
					typeof payload.error === 'string'
						? payload.error
						: mediaType === 'video'
							? i18n._('Video upload failed')
							: i18n._('Image upload failed')
				throw new Error(message)
			}
			if (captions) {
				if (
					payload &&
					typeof payload === 'object' &&
					'url' in payload &&
					typeof payload.url === 'string' &&
					payload.url.startsWith('/resources/post-videos/') &&
					'captionsUrl' in payload &&
					typeof payload.captionsUrl === 'string' &&
					payload.captionsUrl.startsWith('/resources/post-video-captions/') &&
					'captionsLanguage' in payload &&
					typeof payload.captionsLanguage === 'string' &&
					payload.captionsLanguage
				) {
					return {
						url: payload.url,
						captionsUrl: payload.captionsUrl,
						captionsLanguage: payload.captionsLanguage,
					}
				}
			} else if (
				typeof payload === 'string' &&
				/^(?:https?:\/\/|\/)/.test(payload)
			) {
				return payload
			}
			throw new Error(
				mediaType === 'video'
					? i18n._('Video upload returned an invalid response')
					: i18n._('Image upload returned an invalid response'),
			)
		} catch (error) {
			if (error instanceof Error && error.name === 'AbortError') {
				throw new Error(
					mediaType === 'video'
						? i18n._('Video upload timed out')
						: i18n._('Image upload timed out'),
				)
			}
			throw error instanceof Error
				? error
				: new Error(
						mediaType === 'video'
							? i18n._('Video upload failed')
							: i18n._('Image upload failed'),
					)
		} finally {
			clearTimeout(timeout)
		}
	}
	return upload
}
