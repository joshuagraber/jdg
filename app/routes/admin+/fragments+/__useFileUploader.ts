const IMAGE_TIMEOUT = 1000 * 120
const VIDEO_TIMEOUT = 1000 * 60 * 30
const uploadKeys = new WeakMap<File, Map<string, string>>()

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
	return async (file: File, altText: string, title?: string) => {
		let keys = uploadKeys.get(file)
		if (!keys) {
			keys = new Map()
			uploadKeys.set(file, keys)
		}
		const identity = JSON.stringify([path, altText, title ?? ''])
		let uploadKey = keys.get(identity)
		if (!uploadKey) {
			uploadKey = crypto.randomUUID()
			keys.set(identity, uploadKey)
		}
		const formData = new FormData()
		formData.append('file', file)
		formData.append('altText', altText)
		if (title) formData.append('title', title)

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
						: `${mediaType === 'video' ? 'Video' : 'Image'} upload failed`
				throw new Error(message)
			}
			if (
				typeof payload !== 'string' ||
				!payload ||
				!/^(?:https?:\/\/|\/)/.test(payload)
			) {
				throw new Error(
					`${mediaType === 'video' ? 'Video' : 'Image'} upload returned an invalid response`,
				)
			}
			return payload
		} catch (error) {
			if (error instanceof Error && error.name === 'AbortError') {
				throw new Error(
					`${mediaType === 'video' ? 'Video' : 'Image'} upload timed out`,
				)
			}
			throw error instanceof Error
				? error
				: new Error(
						`${mediaType === 'video' ? 'Video' : 'Image'} upload failed`,
					)
		} finally {
			clearTimeout(timeout)
		}
	}
}
