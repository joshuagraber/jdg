import { expect, test, vi } from 'vitest'

vi.mock('#app/utils/db.server.ts', () => ({
	prisma: { $disconnect: vi.fn() },
}))

import {
	assertNoV2AuthoredData,
	backfillHash,
	buildExpectedBackfill,
	main,
	sourceHash,
} from '../../scripts/reconcile-fragments-publication-v2.ts'

const date = (value: string) => new Date(value)

const posts = [
	{
		id: 'draft',
		title: 'Draft',
		slug: 'draft',
		content: 'draft body',
		description: null,
		previewTitle: null,
		previewDescription: null,
		previewImageId: null,
		createdAt: date('2026-01-01T00:00:00.000Z'),
		publishAt: null,
		updatedAt: date('2026-01-02T00:00:00.000Z'),
		authorId: 'user-1',
		archivedAt: null,
	},
	{
		id: 'future',
		title: 'Future',
		slug: 'future',
		content: 'future body',
		description: 'future description',
		previewTitle: 'Future preview',
		previewDescription: null,
		previewImageId: 'image-1',
		createdAt: date('2026-02-01T00:00:00.000Z'),
		publishAt: date('2030-01-01T00:00:00.000Z'),
		updatedAt: date('2026-02-02T00:00:00.000Z'),
		authorId: 'user-1',
		archivedAt: null,
	},
]

function stateFromExpected(expected: ReturnType<typeof buildExpectedBackfill>) {
	return {
		languages: expected.language,
		postLocales: expected.postLocales,
		translations: expected.translations,
		revisions: expected.revisions,
		releases: expected.releases,
		releaseEntries: expected.releaseEntries,
		events: expected.events,
		revisionImages: expected.revisionImages,
		revisionVideos: expected.revisionVideos,
	}
}

test('builds deterministic rows for drafts and both past/future publications', () => {
	const expected = buildExpectedBackfill(posts)

	expect(expected.postLocales).toHaveLength(2)
	expect(expected.translations.map((row) => row.id)).toEqual([
		'translation-en-draft',
		'translation-en-future',
	])
	expect(expected.revisions.map((row) => row.id)).toEqual([
		'revision-en-future-1',
	])
	expect(expected.events[0]?.effectiveAt).toEqual(
		date('2030-01-01T00:00:00.000Z'),
	)
	expect(expected.releaseEntries[0]?.publishedAt).toEqual(
		date('2030-01-01T00:00:00.000Z'),
	)
	expect(expected.revisionImages).toEqual([
		{ revisionId: 'revision-en-future-1', imageId: 'image-1', kind: 'preview' },
	])
})

test('hashes are stable and legacy Post drift is accepted by the V2 guard', () => {
	const expected = buildExpectedBackfill(posts)
	const state = stateFromExpected(expected)
	const changedLegacyPosts = posts.map((post) =>
		post.id === 'draft' ? { ...post, title: 'Changed by old app' } : post,
	)

	expect(sourceHash(posts)).not.toBe(sourceHash(changedLegacyPosts))
	expect(backfillHash(expected)).toBe(backfillHash(state))
	expect(() => assertNoV2AuthoredData(changedLegacyPosts, state)).not.toThrow()
})

test('backfills legacy body media including hidden assets and reports missing references', () => {
	const body = [
		'![Recorded image](/resources/post-images/body-1)',
		'![External image](https://example.org/resources/post-images/outside)',
		'<video controls><source src="/resources/post-videos/video-1" /></video>',
		'![Missing asset](/resources/post-images/missing)',
	].join('\n\n')
	const source = posts.map((post) => ({ ...post, content: body }))
	const output = buildExpectedBackfill(source, {
		images: [
			{
				id: 'body-1',
				s3Key: 'images/body.webp',
				contentType: 'image/webp',
				deletedAt: new Date(),
			},
		],
		videos: [
			{
				id: 'video-1',
				s3Key: 'videos/sample.mp4',
				captions: null,
				contentType: 'video/mp4',
				deletedAt: null,
			},
		],
	})
	expect(output.revisionImages).toEqual([
		{ revisionId: 'revision-en-future-1', imageId: 'image-1', kind: 'preview' },
		{ revisionId: 'revision-en-future-1', imageId: 'body-1', kind: 'body' },
	])
	expect(output.revisionVideos).toEqual([
		{ revisionId: 'revision-en-future-1', videoId: 'video-1' },
	])
	expect(output.mediaIssues).toEqual([
		{ postId: 'future', message: 'The image "missing" was not found.' },
	])
	expect(output.revisions[0]?.content).toBe(body)
})

test('refuses V2 edits that could be lost by reconciliation', () => {
	const expected = buildExpectedBackfill(posts)
	const state = stateFromExpected(expected)
	state.translations = state.translations.map((row, index) =>
		index === 0 ? { ...row, version: 2 } : row,
	)

	expect(() => assertNoV2AuthoredData(posts, state)).toThrow(
		/PostTranslation data exists/,
	)
})

test('requires an explicit write-freeze acknowledgement and disabled flag', async () => {
	await expect(main([])).rejects.toThrow(/--write-freeze/)
	const previous = process.env.FRAGMENTS_PUBLICATION_V2
	process.env.FRAGMENTS_PUBLICATION_V2 = 'true'
	await expect(main(['--write-freeze'])).rejects.toThrow(
		/FRAGMENTS_PUBLICATION_V2/,
	)
	if (previous === undefined) delete process.env.FRAGMENTS_PUBLICATION_V2
	else process.env.FRAGMENTS_PUBLICATION_V2 = previous
})
