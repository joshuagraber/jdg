import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
	db: {
		$transaction: vi.fn(),
		$disconnect: vi.fn(),
		postPublicationEvent: {
			findMany: vi.fn(),
		},
	},
	tx: {
		post: { findUnique: vi.fn() },
		language: { findUnique: vi.fn(), findMany: vi.fn() },
		postLocale: { findMany: vi.fn() },
		postTranslation: {
			findUnique: vi.fn(),
			create: vi.fn(),
			findMany: vi.fn(),
		},
		postRelease: { create: vi.fn() },
		postRevision: { upsert: vi.fn(), findFirst: vi.fn() },
		postReleaseEntry: { create: vi.fn() },
		postPublicationEvent: {
			findFirst: vi.fn(),
			updateMany: vi.fn(),
			create: vi.fn(),
		},
	},
}))

// Keep these policy tests independent of a local database connection.
vi.mock('#app/utils/db.server.ts', () => ({ prisma: mocks.db }))

import { formatScheduleTime } from './publication-time.ts'
import {
	getPublishedTranslationBySlug,
	normalizeLocale,
	parseScheduleTime,
	publishPost,
	requiredLocalesFromPolicy,
	saveWorkingTranslation,
	unpublishPost,
} from './publication.server.ts'

beforeEach(() => {
	vi.stubEnv('FRAGMENTS_PUBLICATION_V2', 'false')
})

afterEach(() => {
	vi.clearAllMocks()
	vi.unstubAllEnvs()
})

test('normalizes locale separators and casing at the service boundary', () => {
	expect(normalizeLocale(' EN_us ')).toBe('en-US')
	expect(normalizeLocale('zh-hant-tw')).toBe('zh-Hant-TW')
	expect(normalizeLocale('IW_il')).toBe('he-IL')
	expect(normalizeLocale('en-US-u-ca-japanese')).toBe('en-US-u-ca-japanese')
	expect(normalizeLocale('en--US')).toBe('')
	expect(normalizeLocale('')).toBe('')
})

test('required defaults apply to every post and per-post overrides are honored', () => {
	const languages = [
		{ locale: 'en', enabled: true, requiredByDefault: true },
		{ locale: 'fr', enabled: true, requiredByDefault: false },
		{ locale: 'de', enabled: false, requiredByDefault: true },
	]
	expect(requiredLocalesFromPolicy(languages, [])).toEqual(['en'])
	expect(
		requiredLocalesFromPolicy(languages, [
			{ locale: 'fr', requiredOverride: true },
			{ locale: 'en', requiredOverride: false },
		]),
	).toEqual(['en', 'fr'])
})

test('working translations allow incomplete drafts but reject stale versions', async () => {
	mocks.db.$transaction.mockImplementation(async (callback) =>
		callback(mocks.tx),
	)
	mocks.tx.language.findUnique.mockResolvedValue({
		locale: 'en',
		enabled: true,
	})
	mocks.tx.postTranslation.findUnique
		.mockResolvedValueOnce(null)
		.mockResolvedValueOnce({ id: 'translation-1', version: 2 })
	mocks.tx.postTranslation.create.mockResolvedValue({
		id: 'translation-1',
		version: 1,
	})

	await expect(
		saveWorkingTranslation({
			postId: 'post-1',
			locale: 'en',
			expectedVersion: 0,
			data: { title: '', slug: '', content: '' },
		}),
	).resolves.toMatchObject({ version: 1 })

	await expect(
		saveWorkingTranslation({
			postId: 'post-1',
			locale: 'en',
			expectedVersion: 1,
			data: { title: 'changed', slug: 'changed', content: 'body' },
		}),
	).rejects.toMatchObject({ code: 'publication_conflict' })
})

test('slug lookup ignores older releases after an unpublish event', async () => {
	mocks.db.postPublicationEvent.findMany.mockResolvedValue([
		{
			id: 'unpublish',
			postId: 'post-1',
			release: null,
		},
		{
			id: 'old-release',
			postId: 'post-1',
			release: {
				id: 'release-1',
				entries: [{ locale: 'en', revision: { slug: 'same' } }],
			},
		},
		{
			id: 'other-release',
			postId: 'post-2',
			release: {
				id: 'release-2',
				entries: [{ locale: 'en', revision: { slug: 'same' } }],
			},
		},
	])

	const result = await getPublishedTranslationBySlug('en', 'same')
	// The first event for post-1 is an unpublish; post-2 remains visible.
	expect(result?.event.id).toBe('other-release')
})

test('unpublish cancels future events in the same transaction', async () => {
	mocks.db.$transaction.mockImplementation(async (callback) =>
		callback(mocks.tx),
	)
	mocks.tx.postPublicationEvent.create.mockResolvedValue({ id: 'unpublish' })
	const effectiveAt = new Date('2030-01-01T00:00:00Z')

	await unpublishPost({ postId: 'post-1', createdById: 'user-1', effectiveAt })

	expect(mocks.tx.postPublicationEvent.updateMany).toHaveBeenCalledWith({
		where: {
			postId: 'post-1',
			canceledAt: null,
			effectiveAt: { gte: effectiveAt },
		},
		data: { canceledAt: expect.any(Date) },
	})
})

test.each([
	{ locales: ['en'], written: ['en', 'fr'], inherited: ['de'] },
	{ locales: undefined, written: ['en', 'fr'], inherited: ['de'] },
	{ locales: ['de'], written: ['de'], inherited: ['en', 'fr'] },
])(
	'publishes the correct working revisions for $locales',
	async ({ locales, written, inherited }) => {
		mocks.db.$transaction.mockImplementation(async (callback) =>
			callback(mocks.tx),
		)
		mocks.tx.post.findUnique.mockResolvedValue({ archivedAt: null })
		const languages = ['en', 'fr', 'de'].map((locale) => ({
			locale,
			enabled: true,
			requiredByDefault: locale !== 'de',
		}))
		mocks.tx.language.findMany.mockResolvedValue(languages)
		mocks.tx.postLocale.findMany.mockResolvedValue([])
		mocks.tx.postTranslation.findMany.mockResolvedValue(
			languages.map(({ locale }) => ({
				postId: 'post-1',
				locale,
				version: 2,
				title: `New ${locale} title`,
				slug: locale,
				content: `New ${locale} body`,
			})),
		)
		const publishedAt = new Date('2020-01-01T00:00:00Z')
		mocks.tx.postPublicationEvent.findFirst.mockResolvedValue({
			postId: 'post-1',
			release: {
				entries: languages.map(({ locale }) => ({
					locale,
					publishedAt,
					revision: { id: `live-${locale}`, slug: locale },
				})),
			},
		})
		mocks.tx.postRevision.findFirst.mockResolvedValue(null)
		mocks.tx.postRevision.upsert.mockImplementation(async ({ create }) => ({
			id: `new-${create.locale}`,
		}))
		mocks.tx.postRelease.create.mockResolvedValue({ id: 'new-release' })
		mocks.tx.postPublicationEvent.create.mockResolvedValue({ id: 'event' })

		await publishPost({ postId: 'post-1', createdById: 'user-1', locales })

		expect(mocks.tx.postPublicationEvent.updateMany).toHaveBeenCalledWith({
			where: {
				postId: 'post-1',
				canceledAt: null,
				effectiveAt: { gt: expect.any(Date) },
			},
			data: { canceledAt: expect.any(Date) },
		})
		expect(
			mocks.tx.postRevision.upsert.mock.calls.map(
				([{ create }]) => create.locale,
			),
		).toEqual(written)
		expect(mocks.tx.postReleaseEntry.create.mock.calls).toHaveLength(3)
		for (const { locale, requiredByDefault } of languages) {
			expect(mocks.tx.postReleaseEntry.create).toHaveBeenCalledWith({
				data: {
					releaseId: 'new-release',
					locale,
					revisionId: `${inherited.includes(locale) ? 'live' : 'new'}-${locale}`,
					required: requiredByDefault,
					publishedAt,
				},
			})
		}
	},
)

test('publish aborts when the editor version is stale', async () => {
	mocks.db.$transaction.mockImplementation(async (callback) =>
		callback(mocks.tx),
	)
	mocks.tx.post.findUnique.mockResolvedValue({ archivedAt: null })
	mocks.tx.language.findMany.mockResolvedValue([
		{ locale: 'en', enabled: true, requiredByDefault: true },
	])
	mocks.tx.postLocale.findMany.mockResolvedValue([])
	mocks.tx.postTranslation.findMany.mockResolvedValue([
		{
			locale: 'en',
			version: 3,
			title: 'title',
			slug: 'slug',
			content: 'body',
		},
	])
	mocks.tx.postPublicationEvent.findFirst.mockResolvedValue(null)

	await expect(
		publishPost({
			postId: 'post-1',
			createdById: 'user-1',
			expectedVersions: { en: 2 },
		}),
	).rejects.toMatchObject({ code: 'publication_conflict' })
	expect(mocks.tx.postRelease.create).not.toHaveBeenCalled()
})

test('publishing cannot claim another post’s previously published slug', async () => {
	mocks.db.$transaction.mockImplementation(async (callback) =>
		callback(mocks.tx),
	)
	mocks.tx.post.findUnique.mockResolvedValue({ archivedAt: null })
	mocks.tx.language.findMany.mockResolvedValue([
		{ locale: 'en', enabled: true, requiredByDefault: true },
	])
	mocks.tx.postLocale.findMany.mockResolvedValue([])
	mocks.tx.postTranslation.findMany.mockResolvedValue([
		{
			locale: 'en',
			version: 1,
			title: 'Title',
			slug: 'reserved',
			content: 'Body',
		},
	])
	mocks.tx.postPublicationEvent.findFirst.mockResolvedValue(null)
	mocks.tx.postRevision.findFirst.mockResolvedValueOnce({
		id: 'other-revision',
	})
	await expect(
		publishPost({ postId: 'post-2', createdById: 'user-1', locales: ['en'] }),
	).rejects.toThrow('already reserved')
	expect(mocks.tx.postRevision.findFirst).toHaveBeenCalledWith({
		where: { locale: 'en', slug: 'reserved', postId: { not: 'post-2' } },
		select: { id: true },
	})
	expect(mocks.tx.postRelease.create).not.toHaveBeenCalled()
})

test.each([
	['posts/another', 'Body', 'in the en slug'],
	['%2F', 'Body', 'in the en slug'],
	['..', 'Body', 'in the en slug'],
	['post?preview=true', 'Body', 'in the en slug'],
	['post#preview', 'Body', 'in the en slug'],
	['slug', '<Broken>', 'Fix the en content before publishing.'],
	['slug', '<Typo />', 'Unknown component <Typo>.'],
	['slug', '<MdxImage.Typo />', 'Unknown component <MdxImage.Typo>.'],
	[
		'slug',
		"import Foo from './file'\n\n<Foo />",
		'does not support MDX imports',
	],
	['slug', '---\ntitle: Test\n---', 'Content is required for en.'],
])(
	'rejects invalid publication content (%s, %s)',
	async (slug, content, error) => {
		mocks.db.$transaction.mockImplementation(async (callback) =>
			callback(mocks.tx),
		)
		mocks.tx.post.findUnique.mockResolvedValue({ archivedAt: null })
		mocks.tx.language.findMany.mockResolvedValue([
			{ locale: 'en', enabled: true, requiredByDefault: true },
		])
		mocks.tx.postLocale.findMany.mockResolvedValue([])
		mocks.tx.postTranslation.findMany.mockResolvedValue([
			{ locale: 'en', version: 1, title: 'Title', slug, content },
		])
		mocks.tx.postPublicationEvent.findFirst.mockResolvedValue(null)

		await expect(
			publishPost({ postId: 'post-1', createdById: 'user-1' }),
		).rejects.toThrow(error)
		expect(mocks.tx.postRelease.create).not.toHaveBeenCalled()
		expect(mocks.tx.postPublicationEvent.create).not.toHaveBeenCalled()
	},
)

test('publishes a Unicode slug and registered or locally declared MDX components', async () => {
	mocks.db.$transaction.mockImplementation(async (callback) =>
		callback(mocks.tx),
	)
	mocks.tx.post.findUnique.mockResolvedValue({ archivedAt: null })
	mocks.tx.language.findMany.mockResolvedValue([
		{ locale: 'en', enabled: true, requiredByDefault: true },
	])
	mocks.tx.postLocale.findMany.mockResolvedValue([])
	mocks.tx.postTranslation.findMany.mockResolvedValue([
		{
			locale: 'en',
			version: 1,
			title: 'Title',
			slug: '你好',
			content:
				'export const Note = () => <em>Note</em>\n\n<Note />\n\n<MdxImage src="/image.png" />',
		},
	])
	mocks.tx.postPublicationEvent.findFirst.mockResolvedValue(null)
	mocks.tx.postRevision.findFirst.mockResolvedValue(null)
	mocks.tx.postRelease.create.mockResolvedValue({ id: 'new-release' })
	mocks.tx.postRevision.upsert.mockResolvedValue({ id: 'revision' })
	mocks.tx.postPublicationEvent.create.mockResolvedValue({ id: 'event' })

	await expect(
		publishPost({ postId: 'post-1', createdById: 'user-1' }),
	).resolves.toMatchObject({ event: { id: 'event' } })
	expect(mocks.tx.postRevision.upsert).toHaveBeenCalledWith(
		expect.objectContaining({
			create: expect.objectContaining({ slug: '你好' }),
		}),
	)
})

test('schedules a unique local time and restores the same input value', () => {
	const timeZone = 'America/New_York'
	const now = new Date('2030-01-01T00:00:00Z')
	const value = '2030-03-10T03:30'
	const scheduled = parseScheduleTime(value, timeZone, now)
	expect(scheduled.toISOString()).toBe('2030-03-10T07:30:00.000Z')
	expect(formatScheduleTime(scheduled, timeZone)).toBe(value)
})

test.each([
	['', 'America/New_York', 'Enter a valid'],
	['2030-02-30T12:00', 'America/New_York', 'Enter a valid'],
	['2030-03-10T02:30', 'America/New_York', 'Enter a valid'],
	['2030-11-03T01:30', 'America/New_York', 'occurs twice'],
	['2030-04-07T01:45', 'Australia/Lord_Howe', 'occurs twice'],
	['2030-02-25T13:00', 'Not/A_Zone', 'Enter a valid'],
	['2029-02-25T13:00', 'America/New_York', 'must be in the future'],
])('rejects invalid schedule times (%s in %s)', (value, timeZone, error) => {
	expect(() =>
		parseScheduleTime(value, timeZone, new Date('2030-01-01T00:00:00Z')),
	).toThrow(error)
})
