import sharp from 'sharp'
import { afterEach, expect, test, vi } from 'vitest'
import {
	cardImageResponse,
	warmCardImage,
	withCardImage,
} from './card-image.server.ts'

afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllEnvs()
})

const request = (path: string) =>
	cardImageResponse(new Request('https://example.org' + path))
const image = 'https://xraylitmag.com/post.png?x=a&y=b'

test('public cards share one download across warmup and all three sizes', async () => {
	const png = await sharp({
		create: { width: 1000, height: 500, channels: 3, background: 'red' },
	})
		.png()
		.toBuffer()
	const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
		new Response(new Uint8Array(png), {
			headers: { 'content-type': 'image/png' },
		}),
	)
	const card = withCardImage({ image })
	expect(fetch).not.toHaveBeenCalled()
	const warming = warmCardImage(image)
	const sizes = card.squareSrcSet!.split(', ').map((src) => src.split(' ')[0]!)
	const responses = await Promise.all([...sizes, card.image!].map(request))
	await warming
	for (const [index, response] of responses.entries()) {
		expect(response.status).toBe(200)
		expect(response.headers.get('Cache-Control')).toContain('max-age=86400')
		expect(response.headers.get('Content-Type')).toBe('image/webp')
		const bytes = await response.arrayBuffer()
		expect(bytes.byteLength).toBeLessThan(png.length)
		expect(await sharp(bytes).metadata()).toMatchObject({
			format: 'webp',
			width: [176, 352, 672][index],
			height: [176, 352, 336][index],
		})
	}
	expect((await request(card.image!)).status).toBe(200)
	expect(fetch).toHaveBeenCalledExactlyOnceWith(
		image,
		expect.objectContaining({
			redirect: 'error',
			signal: expect.any(AbortSignal),
		}),
	)
})

test('only signs configured HTTPS image origins and rejects edited sources before fetching', async () => {
	vi.stubEnv('ASSET_BASE_URL', 'https://cdn.example.org/posts/')
	const fetch = vi.spyOn(globalThis, 'fetch')
	const card = withCardImage({ image: 'https://cdn.example.org/posts/one.png' })
	expect(card.image).toMatch(/^\/resources\/card-image\?/)
	for (const src of [
		'https://cdn.example.org.evil.test/',
		'https://cdn.example.org:8888/',
		'http://cdn.example.org/',
		'https://user@cdn.example.org/',
		'/resources/post-images/local',
		'data:image/png;base64,AA==',
	]) {
		expect(withCardImage({ image: src })).toEqual({ image: src })
		await warmCardImage(src)
	}
	expect(
		(await request(card.image!.replace('one.png', 'two.png'))).status,
	).toBe(404)
	expect(
		(await request('/resources/card-image?src=' + encodeURIComponent(image)))
			.status,
	).toBe(404)
	expect(fetch).not.toHaveBeenCalled()
})

test.each(['offline', 'invalid', 'too-large', 'unsupported'])(
	'falls back to the original on %s and backs off retries',
	async (reason) => {
		const src = image + '&case=' + reason
		const fetch = vi.spyOn(globalThis, 'fetch')
		if (reason === 'offline') fetch.mockRejectedValue(new Error('offline'))
		else
			fetch.mockResolvedValue(
				new Response(
					reason === 'too-large'
						? new Uint8Array(3 * 1024 * 1024 + 1)
						: 'invalid',
					{
						headers: {
							'Content-Type':
								reason === 'unsupported' ? 'image/svg+xml' : 'image/png',
						},
					},
				),
			)
		for (let i = 0; i < 2; i++) {
			const response = await request(withCardImage({ image: src }).image!)
			expect(response.status).toBe(302)
			expect(response.headers.get('Location')).toBe(src)
			expect(response.headers.get('Cache-Control')).toBe('no-store')
		}
		expect(fetch).toHaveBeenCalledTimes(1)
	},
)

test('omits the favicon but preserves the publication title', () => {
	expect(
		withCardImage({
			image: 'https://example.org/favicon.ico?v=2',
			title: 'Publication',
		}),
	).toEqual({ title: 'Publication', image: undefined })
})

test('keeps the BULL story and omits only its blocked header artwork', async () => {
	const preview = {
		title: 'Metaphors Toward ________________ | MrBullBull',
		url: 'https://www.mrbullbull.com/newbull/fiction/metaphors-toward-__________________',
	}
	const path = '/wp-content/uploads/2013/10/BULLheader.svg'
	const fetch = vi.spyOn(globalThis, 'fetch')
	for (const host of ['mrbullbull.com', 'www.mrbullbull.com']) {
		const image = `https://${host}${path}?v=2`
		expect(withCardImage({ ...preview, image })).toEqual({
			...preview,
			image: undefined,
		})
		expect(await warmCardImage(image)).toBe(false)
	}
	for (const image of [
		`https://example.org${path}`,
		'https://mrbullbull.com/story.jpg',
	]) {
		expect(withCardImage({ ...preview, image })).toEqual({ ...preview, image })
	}
	expect(fetch).not.toHaveBeenCalled()
})

test('a cold burst bounds queued work and falls back without losing requests on eviction', async () => {
	let running = 0
	let peak = 0
	const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
		running++
		peak = Math.max(peak, running)
		await new Promise((resolve) => setTimeout(resolve, 2))
		running--
		return new Response(null, { status: 503 })
	})
	const sources = Array.from({ length: 40 }, (_, i) => image + '&batch=' + i)
	const responses = await Promise.all(
		sources.map((src) => request(withCardImage({ image: src }).image!)),
	)
	expect(peak).toBe(2)
	expect(fetch.mock.calls.length).toBeLessThanOrEqual(16)
	expect(responses.map((r) => r.headers.get('Location'))).toEqual(sources)
})
