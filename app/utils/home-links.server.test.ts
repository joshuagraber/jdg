import { expect, test, vi } from 'vitest'
import { cache } from './cache.server.ts'
import { getHomeLinkPreviews } from './home-links.server.ts'

vi.mock('./cache.server.ts', async () => ({
	cache: new Map(),
	cachified: (await import('@epic-web/cachified')).cachified,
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
	const links = getHomeLinkPreviews(urls, origin)
	expect(links.slice(0, 3)).toEqual(urls.slice(0, 3).map((url) => ({ url })))
	await expect(links[3]!.preview).resolves.toMatchObject({
		title: 'Published essay',
	})
	expect(getHomeLinkPreviews([external], origin)[0]!.preview).toMatchObject({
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
	const links = getHomeLinkPreviews([url, url], origin)
	for (const link of links) {
		expect(link.preview).toMatchObject({ title: 'Earlier title' })
	}
	await vi.waitFor(() => {
		expect(getHomeLinkPreviews([url], origin)[0]!.preview).toMatchObject({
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
	const [first, second] = getHomeLinkPreviews([url, url], origin)
	await expect(first!.preview).resolves.toBeNull()
	await expect(second!.preview).resolves.toBeNull()
	finish(new Response('<title>Late essay</title>'))
	await vi.waitFor(() => {
		expect(getHomeLinkPreviews([url], origin)[0]!.preview).toMatchObject({
			title: 'Late essay',
		})
	})
	expect(fetch).toHaveBeenCalledTimes(1)
})
