import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import { loader as loadLinkPreview } from '#app/routes/resources+/link-preview.tsx'
import { prisma } from '#app/utils/db.server.ts'
import {
	getCachedFragmentBySlug,
	getCachedFragmentsIndex,
} from './fragments.server.ts'
import { compileMDX } from './mdx.server.ts'
import {
	getAvailablePublicLanguages,
	getPublicFragmentAlternates,
	getPublicFragmentBySlug,
	getPublicFragments,
	getPublicPublicationVersion,
} from './publication-reader.server.ts'
import {
	cancelScheduledPublication,
	PublicationValidationError,
	publishPost,
	saveWorkingTranslation,
	unpublishPost,
} from './publication.server.ts'

const originalPublicationV2 = process.env.FRAGMENTS_PUBLICATION_V2

type Fixture = {
	actorId: string
	postId: string
	enSlug: string
	frSlug: string
}

async function makeFixture({ frRequired = false } = {}): Promise<Fixture> {
	const token = randomUUID().replaceAll('-', '')
	const actor = await prisma.user.create({
		data: {
			email: `publication-${token}@example.com`,
			username: `publication-${token}`,
		},
	})
	const post = await prisma.post.create({
		data: {
			authorId: actor.id,
			title: `Legacy ${token}`,
			slug: `legacy-${token}`,
			content: 'Legacy content',
		},
	})

	await prisma.language.upsert({
		where: { locale: 'en' },
		update: {
			label: 'English',
			direction: 'ltr',
			enabled: true,
			requiredByDefault: true,
		},
		create: {
			locale: 'en',
			label: 'English',
			direction: 'ltr',
			enabled: true,
			requiredByDefault: true,
		},
	})
	await prisma.language.upsert({
		where: { locale: 'fr' },
		update: {
			label: 'French',
			direction: 'ltr',
			enabled: true,
			requiredByDefault: false,
		},
		create: {
			locale: 'fr',
			label: 'French',
			direction: 'ltr',
			enabled: true,
			requiredByDefault: false,
		},
	})
	if (frRequired) {
		await prisma.postLocale.create({
			data: { postId: post.id, locale: 'fr', requiredOverride: true },
		})
	}
	await prisma.publicationCutover.upsert({
		where: { id: 1 },
		update: { isReconciled: true, reconciledAt: new Date() },
		create: { id: 1, isReconciled: true, reconciledAt: new Date() },
	})
	process.env.FRAGMENTS_PUBLICATION_V2 = 'true'

	return {
		actorId: actor.id,
		postId: post.id,
		enSlug: `english-${token}`,
		frSlug: `french-${token}`,
	}
}

async function saveEnglish(
	fixture: Fixture,
	content: string,
	expectedVersion: number,
) {
	return saveWorkingTranslation({
		postId: fixture.postId,
		locale: 'en',
		expectedVersion,
		data: {
			title: 'English title',
			slug: fixture.enSlug,
			content,
		},
	})
}

async function saveFrench(
	fixture: Fixture,
	content: string,
	expectedVersion: number,
	previewTitle?: string,
) {
	return saveWorkingTranslation({
		postId: fixture.postId,
		locale: 'fr',
		expectedVersion,
		data: {
			title: 'Titre français',
			slug: fixture.frSlug,
			content,
			previewTitle,
		},
	})
}

beforeEach(async () => {
	process.env.FRAGMENTS_PUBLICATION_V2 = 'true'
	await prisma.publicationCutover.upsert({
		where: { id: 1 },
		update: { isReconciled: true, reconciledAt: new Date() },
		create: { id: 1, isReconciled: true, reconciledAt: new Date() },
	})
})

afterAll(() => {
	if (originalPublicationV2 === undefined)
		delete process.env.FRAGMENTS_PUBLICATION_V2
	else process.env.FRAGMENTS_PUBLICATION_V2 = originalPublicationV2
})

test('keeps the live per-locale snapshot stable while a draft changes', async () => {
	const fixture = await makeFixture()
	const publishedAt = new Date('2020-01-01T00:00:00.000Z')
	await saveEnglish(fixture, 'live English content', 0)
	await publishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		effectiveAt: publishedAt,
		expectedVersions: { en: 1 },
	})

	const liveBefore = await getPublicFragmentBySlug({
		slug: fixture.enSlug,
		locale: 'en',
		now: new Date('2020-01-02T00:00:00.000Z'),
	})
	const versionBefore = await getPublicPublicationVersion({
		locale: 'en',
		now: new Date('2020-01-02T00:00:00.000Z'),
	})

	await saveEnglish(fixture, 'new working English content', 1)

	const liveAfter = await getPublicFragmentBySlug({
		slug: fixture.enSlug,
		locale: 'en',
		now: new Date('2020-01-02T00:00:00.000Z'),
	})
	const versionAfter = await getPublicPublicationVersion({
		locale: 'en',
		now: new Date('2020-01-02T00:00:00.000Z'),
	})

	expect(liveAfter).toMatchObject({
		id: fixture.postId,
		content: 'live English content',
		title: 'English title',
		publishAt: publishedAt,
	})
	expect(liveAfter?.revisionId).toBe(liveBefore?.revisionId)
	expect(versionAfter).toEqual(versionBefore)
	expect(
		await prisma.postTranslation.findUnique({
			where: { postId_locale: { postId: fixture.postId, locale: 'en' } },
		}),
	).toMatchObject({ content: 'new working English content', version: 2 })
})

test('records release media and rejects an unavailable asset without changing the live revision', async () => {
	const fixture = await makeFixture()
	const [image, video] = await Promise.all([
		prisma.postImage.create({
			data: {
				contentType: 'image/webp',
				s3Key: 'images/publication.webp',
				altText: 'Library alt text',
			},
		}),
		prisma.postVideo.create({
			data: { contentType: 'video/mp4', s3Key: 'videos/publication.mp4' },
		}),
	])
	const imagePath = `/resources/post-images/${image.id}`
	const videoPath = `/resources/post-videos/${video.id}`
	const content = `![Localized alt text](${imagePath})\n\n<video controls src="${videoPath}" />`
	await saveWorkingTranslation({
		postId: fixture.postId,
		locale: 'en',
		expectedVersion: 0,
		data: {
			title: 'Media example',
			slug: fixture.enSlug,
			content,
			previewImageId: image.id,
		},
	})
	await publishPost({ postId: fixture.postId, createdById: fixture.actorId })

	const revision = await prisma.postRevision.findFirstOrThrow({
		where: { postId: fixture.postId },
		include: { images: true, videos: true },
	})
	expect(revision.images).toEqual(
		expect.arrayContaining([
			{ revisionId: revision.id, imageId: image.id, kind: 'body' },
			{ revisionId: revision.id, imageId: image.id, kind: 'preview' },
		]),
	)
	expect(revision.videos).toEqual([
		{ revisionId: revision.id, videoId: video.id },
	])
	await expect(
		prisma.postVideo.delete({ where: { id: video.id } }),
	).rejects.toMatchObject({
		code: 'P2003',
	})
	await prisma.postImage.update({
		where: { id: image.id },
		data: { altText: 'Updated library alt text', deletedAt: new Date() },
	})
	await saveEnglish(fixture, `${content}\n\nNew working content`, 1)
	await expect(
		publishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			locales: ['en'],
		}),
	).rejects.toThrow(/Fix the en media before publishing.*unavailable/)

	const live = await getPublicFragmentBySlug({
		slug: fixture.enSlug,
		locale: 'en',
	})
	expect(live?.content).toBe(content)
	expect(await compileMDX(content)).toMatchObject({
		code: expect.stringContaining('Localized alt text'),
	})
})

test('scheduling a new release preserves the release effective at that exact instant', async () => {
	const fixture = await makeFixture()
	const boundary = new Date('2031-01-01T10:00:00.000Z')
	const later = new Date('2031-01-01T11:00:00.000Z')
	vi.useFakeTimers({ toFake: ['Date'] })
	try {
		vi.setSystemTime(new Date('2031-01-01T09:00:00.000Z'))
		await saveEnglish(fixture, 'first release at the boundary', 0)
		await publishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			effectiveAt: boundary,
			expectedVersions: { en: 1 },
		})

		await saveEnglish(fixture, 'later release', 1)
		vi.setSystemTime(boundary)
		await publishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			effectiveAt: later,
			locales: ['en'],
			expectedVersions: { en: 2 },
		})

		expect(
			await getPublicFragmentBySlug({
				slug: fixture.enSlug,
				locale: 'en',
				now: boundary,
			}),
		).toMatchObject({
			content: 'first release at the boundary',
		})
		expect(
			await getPublicFragmentBySlug({
				slug: fixture.enSlug,
				locale: 'en',
				now: later,
			}),
		).toMatchObject({
			content: 'later release',
		})
	} finally {
		vi.useRealTimers()
	}
})

test('publishing again and then unpublishing at the same effective instant uses each newest event', async () => {
	const fixture = await makeFixture()
	const boundary = new Date('2031-01-01T10:00:00.000Z')
	vi.useFakeTimers({ toFake: ['Date'] })
	try {
		vi.setSystemTime(new Date('2031-01-01T09:00:00.000Z'))
		await saveEnglish(fixture, 'previous release', 0)
		await publishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			effectiveAt: boundary,
		})
		await saveEnglish(fixture, 'immediate replacement', 1)
		vi.setSystemTime(boundary)
		await publishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			locales: ['en'],
		})
		const readFragment = () =>
			getPublicFragmentBySlug({
				slug: fixture.enSlug,
				locale: 'en',
				now: boundary,
			})
		expect(await readFragment()).toMatchObject({
			content: 'immediate replacement',
		})

		await unpublishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			effectiveAt: boundary,
		})
		expect(await readFragment()).toBeNull()
	} finally {
		vi.useRealTimers()
	}
})

test('serves current fragment previews across a scheduled release and unpublish', async () => {
	const fixture = await makeFixture()
	const publishedAt = new Date('2050-05-01T09:00:00Z')
	const scheduledAt = new Date('2050-05-01T11:00:00Z')
	const unpublishedAt = new Date('2050-05-01T12:00:00Z')
	const frenchPath = `/fragments/fr/${fixture.frSlug}`
	const frenchUrl = `https://www.joshuadgraber.com${frenchPath}`
	const readPreview = async (target: string) => {
		const url = new URL('https://www.joshuadgraber.com/resources/link-preview')
		url.searchParams.set('url', target)
		const response = await loadLinkPreview({
			request: new Request(url),
		} as Parameters<typeof loadLinkPreview>[0])
		expect(response.headers.get('Cache-Control')).toBe('no-store')
		return response.json()
	}

	vi.useFakeTimers({ toFake: ['Date'] })
	try {
		vi.setSystemTime(publishedAt)
		await saveWorkingTranslation({
			postId: fixture.postId,
			locale: 'en',
			expectedVersion: 0,
			data: {
				title: 'English title',
				slug: fixture.enSlug,
				content: 'English body',
				description: 'English description',
				previewTitle: ' ',
				previewDescription: ' ',
			},
		})
		await saveFrench(fixture, 'Corps publié', 0, '  Aperçu publié  ')
		await publishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			locales: ['en', 'fr'],
		})
		await saveFrench(fixture, 'Corps programmé', 1, 'Aperçu programmé')

		expect(await readPreview(frenchUrl)).toMatchObject({
			title: 'Aperçu publié',
		})
		expect(await readPreview(`/fragments/${fixture.enSlug}`)).toMatchObject({
			title: 'English title',
			description: 'English description',
		})
		expect(
			await readPreview(`/fragments/fr/${fixture.enSlug}`),
		).not.toHaveProperty('title')
		expect(
			await readPreview(`/fragments/en/${fixture.enSlug}`),
		).not.toHaveProperty('title')

		const { code } = await compileMDX(`::preview{url="${frenchUrl}"}`)
		expect(code).toContain('LinkPreview')
		expect(code).not.toContain('LinkPreviewStatic')
		expect(code).not.toContain('Aperçu publié')

		vi.setSystemTime(new Date('2050-05-01T10:00:00Z'))
		await publishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			locales: ['fr'],
			effectiveAt: scheduledAt,
		})
		expect(await readPreview(frenchUrl)).toMatchObject({
			title: 'Aperçu publié',
		})
		expect(
			(await getCachedFragmentBySlug({ slug: fixture.frSlug, locale: 'fr' }))
				.post,
		).toMatchObject({ content: 'Corps publié' })
		expect(
			await getCachedFragmentsIndex({ top: 5, skip: 0, locale: 'fr' }),
		).toMatchObject({
			posts: [{ code: expect.stringContaining('Corps publié') }],
		})

		vi.setSystemTime(scheduledAt)
		expect(await readPreview(frenchUrl)).toMatchObject({
			title: 'Aperçu programmé',
		})
		expect(
			(await getCachedFragmentBySlug({ slug: fixture.frSlug, locale: 'fr' }))
				.post,
		).toMatchObject({ content: 'Corps programmé' })
		expect(
			await getCachedFragmentsIndex({ top: 5, skip: 0, locale: 'fr' }),
		).toMatchObject({
			posts: [{ code: expect.stringContaining('Corps programmé') }],
		})

		await unpublishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			effectiveAt: unpublishedAt,
		})
		vi.setSystemTime(unpublishedAt)
		expect(await readPreview(frenchUrl)).not.toHaveProperty('title')
		await expect(
			getCachedFragmentBySlug({ slug: fixture.frSlug, locale: 'fr' }),
		).rejects.toMatchObject({ status: 404 })
		expect(
			await getCachedFragmentsIndex({ top: 5, skip: 0, locale: 'fr' }),
		).toMatchObject({
			posts: [],
			total: 0,
		})
	} finally {
		vi.useRealTimers()
	}
})

test('a disabled locale remains public when its scheduled snapshot takes effect', async () => {
	const fixture = await makeFixture()
	const before = new Date('2050-05-01T10:59:00Z')
	const effectiveAt = new Date('2050-05-01T11:00:00Z')
	await saveEnglish(fixture, 'Published English content', 0)
	await saveFrench(fixture, 'Texte programmé', 0)
	const scheduled = await publishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		effectiveAt,
		locales: ['fr'],
	})
	expect(await getAvailablePublicLanguages(before)).not.toContainEqual(
		expect.objectContaining({ locale: 'fr' }),
	)
	await prisma.language.update({
		where: { locale: 'fr' },
		data: { enabled: false },
	})

	expect(await getAvailablePublicLanguages(before)).not.toContainEqual(
		expect.objectContaining({ locale: 'fr' }),
	)
	expect(await getAvailablePublicLanguages(effectiveAt)).toContainEqual(
		expect.objectContaining({ locale: 'fr' }),
	)
	expect(
		await getPublicFragmentBySlug({
			locale: 'fr',
			slug: fixture.frSlug,
			now: effectiveAt,
		}),
	).toMatchObject({ content: 'Texte programmé' })
	expect(
		await getPublicFragmentAlternates({ releaseId: scheduled.release.id }),
	).toContainEqual({
		locale: 'fr',
		slug: fixture.frSlug,
	})
})

test('rejecting bad MDX preserves the previously scheduled release', async () => {
	const fixture = await makeFixture()
	const effectiveAt = new Date('2050-05-01T11:00:00Z')
	await saveEnglish(fixture, 'Scheduled content', 0)
	const scheduled = await publishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		effectiveAt,
	})
	await saveEnglish(fixture, '<Typo />', 1)

	await expect(
		publishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			effectiveAt,
			locales: ['en'],
		}),
	).rejects.toThrow('Unknown component <Typo>.')
	expect(
		await getPublicFragmentBySlug({ slug: fixture.enSlug, now: effectiveAt }),
	).toMatchObject({ eventId: scheduled.event.id, content: 'Scheduled content' })
})

test('multiple incomplete translations can be saved without slugs', async () => {
	const first = await makeFixture()
	const second = await makeFixture()
	for (const fixture of [first, second]) {
		await saveWorkingTranslation({
			postId: fixture.postId,
			locale: 'fr',
			expectedVersion: 0,
			data: { title: '', slug: '', content: '' },
		})
	}
	const translations = await prisma.postTranslation.findMany({
		where: { postId: { in: [first.postId, second.postId] }, locale: 'fr' },
	})
	expect(translations).toHaveLength(2)
	expect(translations.every((translation) => translation.slug === null)).toBe(
		true,
	)
})

test('blocks a required French release, then publishes both locales atomically', async () => {
	const fixture = await makeFixture({ frRequired: true })
	await saveEnglish(fixture, 'English body', 0)
	await expect(
		publishPost({
			postId: fixture.postId,
			createdById: fixture.actorId,
			locales: ['en', 'fr'],
			expectedVersions: { en: 1 },
		}),
	).rejects.toBeInstanceOf(PublicationValidationError)
	expect(
		await prisma.postRelease.count({ where: { postId: fixture.postId } }),
	).toBe(0)
	expect(
		await prisma.postPublicationEvent.count({
			where: { postId: fixture.postId },
		}),
	).toBe(0)

	await saveFrench(fixture, 'Corps français', 0)
	const publication = await publishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		locales: ['en', 'fr'],
		expectedVersions: { en: 1, fr: 1 },
		effectiveAt: new Date('2020-02-01T00:00:00.000Z'),
	})
	const release = await prisma.postRelease.findUnique({
		where: { id: publication.release.id },
		include: {
			entries: { orderBy: { locale: 'asc' }, include: { revision: true } },
		},
	})
	const now = new Date('2020-02-02T00:00:00.000Z')

	expect(release?.entries.map((entry) => entry.locale)).toEqual(['en', 'fr'])
	expect(release?.entries.map((entry) => entry.required)).toEqual([true, true])
	expect(release?.entries.map((entry) => entry.revision.content)).toEqual([
		'English body',
		'Corps français',
	])
	expect(
		await getPublicFragmentBySlug({ slug: fixture.enSlug, locale: 'en', now }),
	).toMatchObject({
		content: 'English body',
		locale: 'en',
	})
	expect(
		await getPublicFragmentBySlug({ slug: fixture.frSlug, locale: 'fr', now }),
	).toMatchObject({
		content: 'Corps français',
		locale: 'fr',
	})
})

test('adds an optional French translation without changing English publication date or snapshot', async () => {
	const fixture = await makeFixture()
	const englishDate = new Date('2020-03-01T00:00:00.000Z')
	const frenchDate = new Date('2020-03-02T00:00:00.000Z')
	await saveEnglish(fixture, 'Original English', 0)
	await publishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		effectiveAt: englishDate,
		expectedVersions: { en: 1 },
	})
	const firstEnglish = await getPublicFragmentBySlug({
		slug: fixture.enSlug,
		locale: 'en',
		now: englishDate,
	})
	await saveEnglish(fixture, 'Unpublished English edit', 1)
	await saveFrench(fixture, 'Ajout français', 0)
	const second = await publishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		locales: ['fr'],
		effectiveAt: frenchDate,
		expectedVersions: { fr: 1 },
	})
	const release = await prisma.postRelease.findUnique({
		where: { id: second.release.id },
		include: { entries: { orderBy: { locale: 'asc' } } },
	})
	const now = new Date('2020-03-03T00:00:00.000Z')
	const english = await getPublicFragmentBySlug({
		slug: fixture.enSlug,
		locale: 'en',
		now,
	})
	const french = await getPublicFragmentBySlug({
		slug: fixture.frSlug,
		locale: 'fr',
		now,
	})

	expect(release?.entries).toEqual([
		expect.objectContaining({ locale: 'en', publishedAt: englishDate }),
		expect.objectContaining({ locale: 'fr', publishedAt: frenchDate }),
	])
	expect(english).toMatchObject({
		content: 'Original English',
		publishAt: englishDate,
	})
	expect(english?.revisionId).toBe(firstEnglish?.revisionId)
	expect(french).toMatchObject({
		content: 'Ajout français',
		publishAt: frenchDate,
	})
	const alternates = await getPublicFragmentAlternates({
		releaseId: second.release.id,
	})
	expect(alternates).toHaveLength(2)
	expect(alternates).toEqual(
		expect.arrayContaining([
			{ locale: 'en', slug: fixture.enSlug },
			{ locale: 'fr', slug: fixture.frSlug },
		]),
	)
})

test('respects schedule boundaries, cancellation, unpublish, and archived exclusion', async () => {
	const fixture = await makeFixture()
	const initialDate = new Date('2020-04-01T00:00:00.000Z')
	await saveEnglish(fixture, 'Initial body', 0)
	await publishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		effectiveAt: initialDate,
		expectedVersions: { en: 1 },
	})
	await saveEnglish(fixture, 'Scheduled body', 1)
	const now = new Date()
	const scheduledDate = new Date(now.getTime() + 60_000)
	const scheduled = await publishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		effectiveAt: scheduledDate,
		locales: ['en'],
		expectedVersions: { en: 2 },
	})
	const beforeSchedule = await getPublicFragmentBySlug({
		slug: fixture.enSlug,
		locale: 'en',
		now: new Date(scheduledDate.getTime() - 1),
	})
	const atSchedule = await getPublicFragmentBySlug({
		slug: fixture.enSlug,
		locale: 'en',
		now: scheduledDate,
	})
	expect(beforeSchedule?.content).toBe('Initial body')
	expect(atSchedule?.content).toBe('Scheduled body')

	await cancelScheduledPublication(scheduled.event.id, now)
	expect(
		(
			await getPublicFragmentBySlug({
				slug: fixture.enSlug,
				locale: 'en',
				now: scheduledDate,
			})
		)?.content,
	).toBe('Initial body')

	const secondScheduleDate = new Date(now.getTime() + 120_000)
	const secondSchedule = await publishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		effectiveAt: secondScheduleDate,
		locales: ['en'],
		expectedVersions: { en: 2 },
	})
	const unpublishDate = new Date(now.getTime() + 180_000)
	await unpublishPost({
		postId: fixture.postId,
		createdById: fixture.actorId,
		effectiveAt: unpublishDate,
	})
	expect(
		(
			await getPublicFragmentBySlug({
				slug: fixture.enSlug,
				locale: 'en',
				now: secondScheduleDate,
			})
		)?.content,
	).toBe('Scheduled body')
	expect(
		await getPublicFragmentBySlug({
			slug: fixture.enSlug,
			locale: 'en',
			now: unpublishDate,
		}),
	).toBeNull()
	const visibleBeforeArchive = await getPublicFragments({
		locale: 'en',
		now: secondScheduleDate,
	})
	expect(visibleBeforeArchive.some((post) => post.id === fixture.postId)).toBe(
		true,
	)
	await prisma.post.update({
		where: { id: fixture.postId },
		data: { archivedAt: new Date() },
	})
	const visibleAfterArchive = await getPublicFragments({
		locale: 'en',
		now: secondScheduleDate,
	})
	expect(visibleAfterArchive.some((post) => post.id === fixture.postId)).toBe(
		false,
	)
	expect(secondSchedule.event.id).not.toBe(scheduled.event.id)
})
