import { type AppLoadContext } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { resolveFragmentLinkPreview } from '#app/routes/fragments+/$slug.preview.server.ts'
import { getFragmentDocumentPreviews } from '#app/routes/fragments+/__previews.server.ts'
import { readCachedLinkPreview } from './link-preview.server.ts'

vi.mock('#app/routes/fragments+/$slug.preview.server.ts', () => ({
	resolveFragmentLinkPreview: vi.fn(),
}))
vi.mock('./link-preview.server.ts', () => ({
	readCachedLinkPreview: vi.fn(),
}))

const request = new Request('https://example.com/fragments')

beforeEach(() => {
	vi.stubEnv('WHEEL_MONITOR', 'enabled')
	vi.resetAllMocks()
})
afterEach(() => vi.unstubAllEnvs())

test('resolves local previews on every document load and uses cache for external URLs', async () => {
	const local = '/fragments/fr/mon-article'
	const external = 'https://example.net/fragments/external'
	const missing = '/fragments/withdrawn'
	const resolve = vi.mocked(resolveFragmentLinkPreview)
	resolve
		.mockResolvedValueOnce({ url: local, title: 'Dernière version' })
		.mockResolvedValueOnce(null)
		.mockResolvedValue(null)
	vi.mocked(readCachedLinkPreview).mockReturnValue({ title: 'Cached title' })

	const previews = await getFragmentDocumentPreviews(
		[local, external, local, missing],
		request,
	)
	expect(previews).toMatchObject({
		[local]: { title: 'Dernière version', domain: 'example.com' },
		[external]: { title: 'Cached title', domain: 'example.net' },
		[missing]: { title: undefined },
	})
	expect(resolve).toHaveBeenCalledTimes(2)
	expect(resolve.mock.calls[0]?.[0].params).toEqual({
		locale: 'fr',
		slug: 'mon-article',
	})
	expect(readCachedLinkPreview).toHaveBeenCalledExactlyOnceWith(external)

	const afterWithdrawal = await getFragmentDocumentPreviews([local], request)
	expect(afterWithdrawal?.[local]?.title).toBeUndefined()
	expect(resolve).toHaveBeenCalledTimes(3)
})

test('skips preview assembly for router documents, data requests and disabled builds', async () => {
	const urls = ['/fragments/other']
	expect(
		await getFragmentDocumentPreviews(
			urls,
			new Request(request.url + '?wheel=router'),
		),
	).toBeUndefined()
	expect(
		await getFragmentDocumentPreviews(urls, request, {
			isDataRequest: true,
		} as AppLoadContext),
	).toBeUndefined()
	vi.stubEnv('LIGHTWEIGHT_PUBLIC_PAGES', '0')
	expect(await getFragmentDocumentPreviews(urls, request)).toBeUndefined()
	vi.stubEnv('LIGHTWEIGHT_PUBLIC_PAGES', '1')
	vi.stubEnv('WHEEL_MONITOR', '')
	expect(await getFragmentDocumentPreviews(urls, request)).toBeUndefined()
	expect(resolveFragmentLinkPreview).not.toHaveBeenCalled()
	expect(readCachedLinkPreview).not.toHaveBeenCalled()
})
