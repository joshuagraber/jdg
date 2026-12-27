import sharp from 'sharp'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cardImageResponse } from '#app/utils/card-image.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import {
	warmFragmentsIndexPages,
	warmPublishedFragment,
} from '#app/utils/fragments.server.ts'
import { getPublicFragments } from '#app/utils/publication-reader.server.ts'
import { loader as writingLoader } from '../writing.tsx'
import { loader } from './prewarm.tsx'

vi.mock('#app/utils/home-links.server.ts', () => ({
	getHomeLinkUrls: vi.fn(async () => []),
	getHomeLinkPreviews: vi.fn(async () => []),
}))
vi.mock('#app/utils/fragments.server.ts', () => ({
	warmFragmentsIndexPages: vi.fn(),
	warmPublishedFragment: vi.fn(),
}))
vi.mock(
	import('#app/utils/publication-reader.server.ts'),
	async (importOriginal) => ({
		...(await importOriginal()),
		getPublicFragments: vi.fn(),
	}),
)

beforeEach(() => {
	vi.clearAllMocks()
	vi.stubEnv('INTERNAL_COMMAND_TOKEN', 'test-prewarm')
})
afterEach(() => vi.unstubAllEnvs())

const origin = 'https://example.com'
const request = (target: string, token = 'test-prewarm') =>
	new Request(origin + '/resources/prewarm?target=' + target, {
		headers: { Authorization: 'Bearer ' + token },
	})

test.each(['legacy', 'v2'])(
	'warms the Writing card images during %s fragment prewarm',
	async (mode) => {
		const assetBase = 'https://cdn.example.com/' + mode
		vi.stubEnv('ASSET_BASE_URL', assetBase)
		vi.stubEnv('FRAGMENTS_PUBLICATION_V2', String(mode === 'v2'))

		const fixtures = [
			'large.png',
			'offline.png',
			null,
			'favicon.ico',
			'old.png',
		]
		const posts = fixtures.map((s3Key, index) => {
			const slug = 'fragment-' + index
			return {
				id: slug,
				slug,
				title: slug,
				content: '',
				description: null,
				previewTitle: null,
				previewDescription: null,
				previewImageId: s3Key,
				previewImage: s3Key ? { s3Key } : null,
				publishAt: new Date(Date.UTC(2020, 0, 31 - index)),
				eventId: 'event-' + index,
				releaseId: 'release-' + index,
				revisionId: 'revision-' + index,
				locale: 'en',
				eventEffectiveAt: new Date(Date.UTC(2020, 0, 31 - index)),
			}
		})

		if (mode === 'v2') {
			vi.mocked(getPublicFragments).mockResolvedValue(posts)
		} else {
			const author = await prisma.user.create({
				data: { username: 'prewarm-test', email: 'prewarm@example.com' },
			})
			await prisma.postImage.createMany({
				data: fixtures
					.filter((key) => key !== null)
					.map((s3Key) => ({ id: s3Key, s3Key, contentType: 'image/png' })),
			})
			await prisma.post.createMany({
				data: posts.map(({ slug, publishAt, previewImageId }) => ({
					slug,
					publishAt,
					previewImageId,
					title: slug,
					content: '',
					authorId: author.id,
				})),
			})
			await prisma.post.create({
				data: {
					slug: 'scheduled',
					title: 'Scheduled',
					content: '',
					authorId: author.id,
					previewImageId: 'old.png',
					publishAt: new Date('2999-01-01T00:00:00.000Z'),
				},
			})
		}

		const png = await sharp({
			create: { width: 1000, height: 500, channels: 3, background: 'red' },
		})
			.png()
			.toBuffer()
		const fetch = vi
			.spyOn(globalThis, 'fetch')
			.mockImplementation(async (url) => {
				if (url !== assetBase + '/large.png') throw new Error('offline')
				return new Response(new Uint8Array(png), {
					headers: { 'content-type': 'image/png' },
				})
			})

		const response = await loader({ request: request('fragments') })
		expect(response).toHaveProperty('data.fragmentThumbnails', 1)
		expect(response).toHaveProperty(
			'data.fragmentThumbnailMs',
			expect.any(Number),
		)
		expect(warmPublishedFragment).toHaveBeenCalledTimes(mode === 'v2' ? 5 : 6)
		expect(warmFragmentsIndexPages).toHaveBeenCalledWith({ top: 5 })
		expect(fetch.mock.calls.map(([url]) => url)).toEqual([
			assetBase + '/large.png',
			assetBase + '/offline.png',
		])

		if (mode === 'v2') expect(getPublicFragments).toHaveBeenCalledTimes(1)
		const url = new URL('/writing', origin)
		const { data } = await writingLoader({
			request: new Request(url),
			url,
			pattern: '/writing',
			context: {},
			params: {},
		})
		expect(data.fragments.map(({ slug }) => slug)).toEqual(
			posts.slice(0, 4).map(({ slug }) => slug),
		)
		const firstCard = data.fragments[0]!
		const thumbnail = await cardImageResponse(
			new Request(origin + firstCard.preview.image),
		)
		expect(thumbnail.status).toBe(200)
		expect(thumbnail.headers.get('content-type')).toBe('image/webp')
		expect(fetch).toHaveBeenCalledTimes(2)
		if (mode === 'v2') {
			expect(vi.mocked(getPublicFragments).mock.calls).toEqual([
				[{ locale: 'en' }],
				[{ locale: 'en' }],
			])
		}
	},
)

test('requires authentication and skips fragment warming for link-only requests', async () => {
	const denied = await loader({ request: request('fragments', 'wrong-token') })
	expect(denied).toHaveProperty('status', 403)
	const response = await loader({ request: request('link-previews') })
	expect(response).toHaveProperty('data.fragmentThumbnails', 0)
	expect(response).toHaveProperty('data.fragmentThumbnailMs', 0)
	expect(warmPublishedFragment).not.toHaveBeenCalled()
	expect(warmFragmentsIndexPages).not.toHaveBeenCalled()
})
