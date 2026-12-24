import { expect, test, vi } from 'vitest'
import { resolveFragmentLinkPreview } from '#app/routes/fragments+/$slug.preview.server.ts'
import { cache } from './cache.server.ts'
import { getHomeLinkPreviews } from './home-links.server.ts'

vi.mock('./cache.server.ts', async () => ({
	cache: new Map(),
	cachified: (await import('@epic-web/cachified')).cachified,
}))

vi.mock('#app/routes/fragments+/$slug.preview.server.ts', () => ({
	resolveFragmentLinkPreview: vi.fn(),
}))

const origin = 'https://staging.example.com'

test('keeps local fragments dynamic but caches external publications with similar paths', async () => {
	const fetch = vi
		.spyOn(globalThis, 'fetch')
		.mockResolvedValue(new Response('<title>Published essay</title>'))
	const external = 'https://journal.example.com/fragments/essay'
	const urls = [
		'/fragments/essay',
		origin + '/fragments/es/essay',
		'https://www.joshuadgraber.com/fragments/essay',
		external,
	]
	const links = await getHomeLinkPreviews(urls, origin)
	expect(links.slice(0, 3)).toEqual(urls.slice(0, 3).map((url) => ({ url })))
	await expect(links[3]!.preview).resolves.toMatchObject({
		title: 'Published essay',
	})
	expect(
		(await getHomeLinkPreviews([external], origin))[0]!.preview,
	).toMatchObject({
		title: 'Published essay',
	})
	expect(fetch).toHaveBeenCalledTimes(1)
})

test('serves stale cards immediately while refreshing them once', async () => {
	const url = 'https://journal.example.com/stale'
	await cache.set('link-preview:' + url, {
		metadata: { createdTime: Date.now() - 2000, ttl: 1000, swr: 60000 },
		value: { title: 'Earlier title' },
	})
	const fetch = vi
		.spyOn(globalThis, 'fetch')
		.mockResolvedValue(new Response('<title>Updated title</title>'))
	const links = await getHomeLinkPreviews([url, url], origin)
	for (const link of links) {
		expect(link.preview).toMatchObject({ title: 'Earlier title' })
	}
	await vi.waitFor(async () => {
		expect(
			(await getHomeLinkPreviews([url], origin))[0]!.preview,
		).toMatchObject({
			title: 'Updated title',
		})
	})
	expect(fetch).toHaveBeenCalledTimes(1)
})

test('a slow publisher times out per card and fills the cache without a second fetch', async () => {
	const url = 'https://journal.example.com/slow'
	let finish!: (response: Response) => void
	const response = new Promise<Response>((resolve) => {
		finish = resolve
	})
	const fetch = vi.spyOn(globalThis, 'fetch').mockReturnValue(response)
	const [first, second] = await getHomeLinkPreviews([url, url], origin)
	await expect(first!.preview).resolves.toBeNull()
	await expect(second!.preview).resolves.toBeNull()
	finish(new Response('<title>Late essay</title>'))
	await vi.waitFor(async () => {
		expect(
			(await getHomeLinkPreviews([url], origin))[0]!.preview,
		).toMatchObject({
			title: 'Late essay',
		})
	})
	expect(fetch).toHaveBeenCalledTimes(1)
})

test('resolves local publication cards before rendering and preserves failed links', async () => {
	vi.mocked(resolveFragmentLinkPreview)
		.mockResolvedValueOnce({
			url: '/fragments/essay',
			title: 'Published local essay',
			description: null,
			image: null,
			domain: null,
		})
		.mockResolvedValueOnce(null)
		.mockRejectedValueOnce(new Error('Lookup failed'))
	const urls = ['/fragments/essay', '/fragments/missing', '/fragments/failing']
	const previews = await getHomeLinkPreviews(urls, origin, true)
	expect(previews[0]).toMatchObject({
		url: urls[0],
		domain: 'staging.example.com',
		preview: { title: 'Published local essay' },
	})
	for (const [index, preview] of previews.slice(1).entries()) {
		expect(preview).toMatchObject({
			url: urls[index + 1],
			domain: 'staging.example.com',
			preview: null,
		})
	}
})
