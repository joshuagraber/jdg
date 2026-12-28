import { createHmac, timingSafeEqual } from 'node:crypto'
import { LRUCache } from 'lru-cache'
import sharp from 'sharp'

const publishers = new Set([
	'https://xraylitmag.com',
	'https://www.post-gazette.com',
	'https://i0.wp.com',
	'https://backend.artreview.com',
])

function allowed(url: URL) {
	return (
		url.protocol === 'https:' &&
		!url.username &&
		!url.password &&
		(publishers.has(url.origin) ||
			url.origin === URL.parse(process.env.ASSET_BASE_URL ?? '')?.origin)
	)
}

function signature(src: string) {
	return createHmac('sha256', process.env.SESSION_SECRET)
		.update('card-image:v1:' + src)
		.digest('base64url')
}

function omitCardImage(url: URL) {
	// BULL's site header rejects cross-origin embedding, including on cached cards.
	return (
		/\/favicon\.ico$/i.test(url.pathname) ||
		((url.hostname === 'mrbullbull.com' ||
			url.hostname === 'www.mrbullbull.com') &&
			url.pathname === '/wp-content/uploads/2013/10/BULLheader.svg')
	)
}

function canOptimize(url: URL) {
	return allowed(url) && url.href.length <= 2048
}

export function withCardImage<T extends { image?: string | null }>(
	preview: T,
): Omit<T, 'image'> & { image?: string | null; squareSrcSet?: string } {
	const url = preview.image && URL.parse(preview.image)
	if (url && omitCardImage(url)) return { ...preview, image: undefined }
	if (!url || !canOptimize(url)) return preview
	const src = url.href
	const image =
		'/resources/card-image?' + new URLSearchParams({ src, sig: signature(src) })
	return {
		...preview,
		image,
		squareSrcSet: image + '&size=1 1x, ' + image + '&size=2 2x',
	}
}

const maxBytes = 3 * 1024 * 1024

async function thumbnails(src: string, signal: AbortSignal) {
	const response = await fetch(src, {
		redirect: 'error',
		signal,
	})
	const body = response.body
	if (
		!body ||
		!response.ok ||
		Number(response.headers.get('content-length')) > maxBytes ||
		!/^image\/(jpeg|png|webp)(;|$)/i.test(
			response.headers.get('content-type') ?? '',
		)
	) {
		await body?.cancel()
		return {}
	}
	const chunks: Uint8Array[] = []
	let size = 0
	for await (const chunk of body) {
		size += chunk.length
		if (size > maxBytes) return {}
		chunks.push(chunk)
	}
	const image = sharp(Buffer.concat(chunks), { limitInputPixels: 8_000_000 })
	const { format, pages } = await image.metadata()
	if (!['jpeg', 'png', 'webp'].includes(format) || (pages ?? 1) > 1) return {}

	// Desktop cards are 176px square. Narrow screens use the full card width.
	async function resize(width: number, height?: number) {
		const bytes = await image
			.clone()
			.rotate()
			.resize({ width, height, withoutEnlargement: true })
			.webp({ quality: height ? 80 : 74 })
			.toBuffer()
		return bytes.length < size && bytes.length <= 128 * 1024 ? bytes : undefined
	}
	return {
		small: await resize(176, 176),
		square: await resize(352, 352),
		wide: await resize(672),
	}
}

type Thumbnails = { small?: Buffer; square?: Buffer; wide?: Buffer }
// Limit cold page loads to two simultaneous downloads/decodes on the shared VM.
const active = new Set<Promise<Thumbnails>>()
let pending = 0
const cache = new LRUCache<string, Thumbnails>({
	max: 32,
	ttl: 24 * 60 * 60 * 1000,
	async fetchMethod(src, _stale, { options, signal }) {
		// A large burst should use originals rather than build up a long queue.
		if (pending >= 16) return undefined
		pending++
		try {
			const deadline = AbortSignal.any([signal, AbortSignal.timeout(3500)])
			while (active.size >= 2 && !deadline.aborted) await Promise.race(active)
			if (deadline.aborted) return undefined
			const job: Promise<Thumbnails> = thumbnails(src, deadline).catch(
				() => ({}),
			)
			active.add(job)
			const result = await job
			active.delete(job)
			if (!result.wide && !result.square && !result.small)
				options.ttl = 5 * 60 * 1000
			return result
		} finally {
			pending--
		}
	},
})

export async function warmCardImage(image: unknown) {
	const url = typeof image === 'string' && URL.parse(image)
	if (!url || omitCardImage(url) || !canOptimize(url)) return false
	const images = await cache.fetch(url.href).catch(() => undefined)
	return Boolean(images?.small || images?.square || images?.wide)
}

export async function cardImageResponse(request: Request) {
	const params = new URL(request.url).searchParams
	const src = params.get('src') ?? ''
	const sig = Buffer.from(params.get('sig') ?? '')
	const url = URL.parse(src)
	if (
		!url ||
		!allowed(url) ||
		sig.length !== 43 ||
		!timingSafeEqual(sig, Buffer.from(signature(src)))
	) {
		return new Response('Not found', { status: 404 })
	}
	// Eviction can abort an in-flight fetch.
	const images = await cache.fetch(src).catch(() => undefined)
	const size = params.get('size')
	const bytes =
		size === '1' ? images?.small : size === '2' ? images?.square : images?.wide
	if (!bytes)
		return new Response(null, {
			status: 302,
			headers: { Location: src, 'Cache-Control': 'no-store' },
		})
	return new Response(new Uint8Array(bytes), {
		headers: {
			'Content-Type': 'image/webp',
			'Cache-Control': 'public, max-age=86400',
			'X-Content-Type-Options': 'nosniff',
		},
	})
}
