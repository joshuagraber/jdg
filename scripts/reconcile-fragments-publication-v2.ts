import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { type Prisma } from '@prisma/client'
import { prisma } from '#app/utils/db.server.ts'
import {
	mediaAssetSelect,
	mediaVideoAssetSelect,
	parseManagedMedia,
	resolveMediaManifest,
} from '#app/utils/publication-media.server.ts'

/**
 * Rebuild the deterministic V2 rows from the legacy Post table immediately
 * before enabling the V2 flag. Run this during a write freeze:
 *
 *   node scripts/reconcile-fragments-publication-v2.ts --write-freeze
 *
 * The command is deliberately conservative. It accepts drift caused by the
 * old app changing Post rows, but refuses to overwrite any V2-authored data.
 */

type LegacyPost = {
	id: string
	title: string
	slug: string
	content: string
	description: string | null
	previewTitle: string | null
	previewDescription: string | null
	previewImageId: string | null
	createdAt: Date
	publishAt: Date | null
	updatedAt: Date
	authorId: string
	archivedAt: Date | null
}

type ExpectedBackfill = {
	language: {
		locale: string
		label: string
		direction: string
		enabled: boolean
		requiredByDefault: boolean
	}[]
	postLocales: {
		postId: string
		locale: string
		requiredOverride: boolean | null
		createdAt: Date
	}[]
	translations: {
		id: string
		postId: string
		locale: string
		title: string
		slug: string
		content: string
		description: string | null
		previewTitle: string | null
		previewDescription: string | null
		previewImageId: string | null
		version: number
		createdAt: Date
		updatedAt: Date
	}[]
	revisions: {
		id: string
		postId: string
		locale: string
		sourceVersion: number
		title: string
		slug: string
		content: string
		description: string | null
		previewTitle: string | null
		previewDescription: string | null
		previewImageId: string | null
		createdById: string
		createdAt: Date
	}[]
	releases: {
		id: string
		postId: string
		createdById: string
		createdAt: Date
	}[]
	releaseEntries: {
		releaseId: string
		locale: string
		revisionId: string
		required: boolean
		publishedAt: Date
	}[]
	events: {
		id: string
		postId: string
		releaseId: string
		effectiveAt: Date
		canceledAt: Date | null
		createdById: string
		createdAt: Date
		updatedAt: Date
	}[]
	revisionImages: {
		revisionId: string
		imageId: string
		kind: string
	}[]
	revisionVideos: {
		revisionId: string
		videoId: string
	}[]
	mediaIssues: { postId: string; message: string }[]
}

type V2State = {
	languages: Array<Record<string, unknown>>
	postLocales: Array<Record<string, unknown>>
	translations: Array<Record<string, unknown>>
	revisions: Array<Record<string, unknown>>
	releases: Array<Record<string, unknown>>
	releaseEntries: Array<Record<string, unknown>>
	events: Array<Record<string, unknown>>
	revisionImages: Array<Record<string, unknown>>
	revisionVideos: Array<Record<string, unknown>>
}

type MediaCatalog = Awaited<ReturnType<typeof loadMediaCatalog>>

const db = prisma as any

// LiteFS writes can exceed Prisma's default five-second transaction timeout.
const transactionOptions = { timeout: 300_000 }

function translationId(postId: string) {
	return `translation-en-${postId}`
}

function revisionId(postId: string) {
	return `revision-en-${postId}-1`
}

function releaseId(postId: string) {
	return `release-${postId}-1`
}

function publicationId(postId: string) {
	return `publication-${postId}-1`
}

function buildRevisionMedia(
	revisions: Pick<
		ExpectedBackfill['revisions'][number],
		'id' | 'postId' | 'previewImageId' | 'content'
	>[],
	assets?: MediaCatalog,
) {
	const revisionImages: ExpectedBackfill['revisionImages'] = []
	const revisionVideos: ExpectedBackfill['revisionVideos'] = []
	const mediaIssues: ExpectedBackfill['mediaIssues'] = []
	for (const { id: revisionId, postId, previewImageId, content } of revisions) {
		if (previewImageId) {
			revisionImages.push({
				revisionId,
				imageId: previewImageId,
				kind: 'preview',
			})
		}
		if (!assets) continue
		let references: ReturnType<typeof parseManagedMedia>
		try {
			references = parseManagedMedia(content)
		} catch {
			mediaIssues.push({
				postId,
				message: 'Could not parse the legacy MDX for media references.',
			})
			continue
		}
		const manifest = resolveMediaManifest(
			references,
			null,
			assets.images,
			assets.videos,
			{ includeHidden: true },
		)
		revisionImages.push(
			...manifest.images.map((entry) => ({ revisionId, ...entry })),
		)
		revisionVideos.push(
			...manifest.videos.map((entry) => ({ revisionId, ...entry })),
		)
		for (const message of manifest.issues) mediaIssues.push({ postId, message })
	}
	return { revisionImages, revisionVideos, mediaIssues }
}

async function loadMediaCatalog(tx: Prisma.TransactionClient) {
	const [images, videos] = await Promise.all([
		tx.postImage.findMany({ select: mediaAssetSelect }),
		tx.postVideo.findMany({ select: mediaVideoAssetSelect }),
	])
	return { images, videos }
}

export function buildExpectedBackfill(
	posts: LegacyPost[],
	assets?: MediaCatalog,
): ExpectedBackfill {
	const sortedPosts = [...posts].sort((a, b) => a.id.localeCompare(b.id))
	const published = sortedPosts.filter((post) => post.publishAt !== null)
	const revisions = published.map((post) => ({
		id: revisionId(post.id),
		postId: post.id,
		locale: 'en',
		sourceVersion: 1,
		title: post.title,
		slug: post.slug,
		content: post.content,
		description: post.description,
		previewTitle: post.previewTitle,
		previewDescription: post.previewDescription,
		previewImageId: post.previewImageId,
		createdById: post.authorId,
		createdAt: post.updatedAt,
	}))

	return {
		language: [
			{
				locale: 'en',
				label: 'English',
				direction: 'ltr',
				enabled: true,
				requiredByDefault: true,
			},
		],
		postLocales: sortedPosts.map((post) => ({
			postId: post.id,
			locale: 'en',
			requiredOverride: null,
			createdAt: post.createdAt,
		})),
		translations: sortedPosts.map((post) => ({
			id: translationId(post.id),
			postId: post.id,
			locale: 'en',
			title: post.title,
			slug: post.slug,
			content: post.content,
			description: post.description,
			previewTitle: post.previewTitle,
			previewDescription: post.previewDescription,
			previewImageId: post.previewImageId,
			version: 1,
			createdAt: post.createdAt,
			updatedAt: post.updatedAt,
		})),
		revisions,
		releases: published.map((post) => ({
			id: releaseId(post.id),
			postId: post.id,
			createdById: post.authorId,
			createdAt: post.updatedAt,
		})),
		releaseEntries: published.map((post) => ({
			releaseId: releaseId(post.id),
			locale: 'en',
			revisionId: revisionId(post.id),
			required: true,
			publishedAt: post.publishAt as Date,
		})),
		events: published.map((post) => ({
			id: publicationId(post.id),
			postId: post.id,
			releaseId: releaseId(post.id),
			effectiveAt: post.publishAt as Date,
			canceledAt: null,
			createdById: post.authorId,
			createdAt: post.updatedAt,
			updatedAt: post.updatedAt,
		})),
		...buildRevisionMedia(revisions, assets),
	}
}

function canonicalize(value: unknown): unknown {
	if (value instanceof Date) return value.toISOString()
	if (Array.isArray(value)) return value.map(canonicalize)
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value as Record<string, unknown>)
				.sort(([left], [right]) => left.localeCompare(right))
				.map(([key, item]) => [key, canonicalize(item)]),
		)
	}
	return value
}

export function stableHash(value: unknown) {
	return createHash('sha256')
		.update(JSON.stringify(canonicalize(value)))
		.digest('hex')
}

function sourceProjection(posts: LegacyPost[]) {
	return [...posts]
		.sort((a, b) => a.id.localeCompare(b.id))
		.map(
			({
				id,
				title,
				slug,
				content,
				description,
				previewTitle,
				previewDescription,
				previewImageId,
				createdAt,
				publishAt,
				updatedAt,
				authorId,
			}) => ({
				id,
				title,
				slug,
				content,
				description,
				previewTitle,
				previewDescription,
				previewImageId,
				createdAt,
				publishAt,
				updatedAt,
				authorId,
			}),
		)
}

export function sourceHash(posts: LegacyPost[]) {
	return stableHash(sourceProjection(posts))
}

function sortedRows(rows: unknown[]) {
	return [...rows].sort((left, right) =>
		JSON.stringify(canonicalize(left)).localeCompare(
			JSON.stringify(canonicalize(right)),
		),
	)
}

function asV2State(value: ExpectedBackfill | V2State): V2State {
	if ('language' in value) {
		return {
			languages: value.language,
			postLocales: value.postLocales,
			translations: value.translations,
			revisions: value.revisions,
			releases: value.releases,
			releaseEntries: value.releaseEntries,
			events: value.events,
			revisionImages: value.revisionImages,
			revisionVideos: value.revisionVideos,
		} as unknown as V2State
	}
	return value
}

function tableProjection(
	value: ExpectedBackfill | V2State,
): Record<string, unknown[]> {
	const state = asV2State(value)
	return {
		languages: sortedRows(
			state.languages.map(
				({ locale, label, direction, enabled, requiredByDefault }) => ({
					locale,
					label,
					direction,
					enabled,
					requiredByDefault,
				}),
			),
		),
		postLocales: sortedRows(
			state.postLocales.map(
				({ postId, locale, requiredOverride, createdAt }) => ({
					postId,
					locale,
					requiredOverride,
					createdAt,
				}),
			),
		),
		translations: sortedRows(
			state.translations.map(
				({
					id,
					postId,
					locale,
					title,
					slug,
					content,
					description,
					previewTitle,
					previewDescription,
					previewImageId,
					version,
					createdAt,
					updatedAt,
				}) => ({
					id,
					postId,
					locale,
					title,
					slug,
					content,
					description,
					previewTitle,
					previewDescription,
					previewImageId,
					version,
					createdAt,
					updatedAt,
				}),
			),
		),
		revisions: sortedRows(
			state.revisions.map(
				({
					id,
					postId,
					locale,
					sourceVersion,
					title,
					slug,
					content,
					description,
					previewTitle,
					previewDescription,
					previewImageId,
					createdById,
					createdAt,
				}) => ({
					id,
					postId,
					locale,
					sourceVersion,
					title,
					slug,
					content,
					description,
					previewTitle,
					previewDescription,
					previewImageId,
					createdById,
					createdAt,
				}),
			),
		),
		releases: sortedRows(
			state.releases.map(({ id, postId, createdById, createdAt }) => ({
				id,
				postId,
				createdById,
				createdAt,
			})),
		),
		releaseEntries: sortedRows(
			state.releaseEntries.map(
				({ releaseId, locale, revisionId, required, publishedAt }) => ({
					releaseId,
					locale,
					revisionId,
					required,
					publishedAt,
				}),
			),
		),
		events: sortedRows(
			state.events.map(
				({
					id,
					postId,
					releaseId,
					effectiveAt,
					canceledAt,
					createdById,
					createdAt,
					updatedAt,
				}) => ({
					id,
					postId,
					releaseId,
					effectiveAt,
					canceledAt,
					createdById,
					createdAt,
					updatedAt,
				}),
			),
		),
		revisionImages: sortedRows(
			state.revisionImages.map(({ revisionId, imageId, kind }) => ({
				revisionId,
				imageId,
				kind,
			})),
		),
		revisionVideos: sortedRows(
			state.revisionVideos.map(({ revisionId, videoId }) => ({
				revisionId,
				videoId,
			})),
		),
	}
}

export function backfillHash(value: ExpectedBackfill | V2State) {
	return stableHash(tableProjection(value))
}

function mismatchMessage(table: string) {
	return `Refusing reconciliation: V2-authored or unsupported ${table} data exists. Freeze writes and inspect it before cutover.`
}

/**
 * Detect V2 rows without comparing content to Post. Content may have drifted
 * because the old app was still writing Post after the additive migration.
 */
export function assertNoV2AuthoredData(posts: LegacyPost[], state: V2State) {
	if (
		state.languages.length !== 1 ||
		!state.languages.some(
			(language) =>
				language.locale === 'en' &&
				language.label === 'English' &&
				language.direction === 'ltr' &&
				language.enabled === true &&
				language.requiredByDefault === true,
		)
	) {
		throw new Error(mismatchMessage('Language'))
	}
	if (
		state.postLocales.some(
			(row) => row.locale !== 'en' || row.requiredOverride !== null,
		)
	) {
		throw new Error(mismatchMessage('PostLocale'))
	}
	if (
		state.translations.some(
			(row) =>
				row.locale !== 'en' ||
				row.id !== translationId(String(row.postId)) ||
				row.version !== 1,
		)
	) {
		throw new Error(mismatchMessage('PostTranslation'))
	}
	if (
		state.revisions.some(
			(row) =>
				row.locale !== 'en' ||
				row.id !== revisionId(String(row.postId)) ||
				row.sourceVersion !== 1,
		)
	) {
		throw new Error(mismatchMessage('PostRevision'))
	}
	if (state.releases.some((row) => row.id !== releaseId(String(row.postId)))) {
		throw new Error(mismatchMessage('PostRelease'))
	}
	const expectedPublished = new Map(
		posts
			.filter((post) => post.publishAt !== null)
			.map((post) => [revisionId(post.id), post.id]),
	)
	if (
		state.releaseEntries.some((row) => {
			const postId = expectedPublished.get(String(row.revisionId))
			return (
				!postId ||
				row.locale !== 'en' ||
				row.required !== true ||
				row.releaseId !== releaseId(postId)
			)
		})
	) {
		throw new Error(mismatchMessage('PostReleaseEntry'))
	}
	if (
		state.events.some(
			(row) =>
				row.id !== publicationId(String(row.postId)) ||
				row.releaseId !== releaseId(String(row.postId)) ||
				row.canceledAt !== null,
		)
	) {
		throw new Error(mismatchMessage('PostPublicationEvent'))
	}
	const expectedPreviewImages = new Set(
		state.revisions
			.filter((revision) => revision.previewImageId !== null)
			.map((revision) => `${revision.id}\0${revision.previewImageId}\0preview`),
	)
	if (
		state.revisionImages.some(
			(row) =>
				!expectedPreviewImages.has(
					`${String(row.revisionId)}\0${String(row.imageId)}\0${String(row.kind)}`,
				),
		) ||
		state.revisionVideos.length
	) {
		throw new Error(mismatchMessage('revision media manifest'))
	}
	if (posts.some((post) => post.archivedAt !== null)) {
		throw new Error(mismatchMessage('archived Post'))
	}
}

async function loadPosts(tx: any): Promise<LegacyPost[]> {
	return tx.post.findMany({
		select: {
			id: true,
			title: true,
			slug: true,
			content: true,
			description: true,
			previewTitle: true,
			previewDescription: true,
			previewImageId: true,
			createdAt: true,
			publishAt: true,
			updatedAt: true,
			authorId: true,
			archivedAt: true,
		},
		orderBy: { id: 'asc' },
	})
}

async function loadV2State(tx: any): Promise<V2State> {
	const [
		languages,
		postLocales,
		translations,
		revisions,
		releases,
		releaseEntries,
		events,
		revisionImages,
		revisionVideos,
	] = await Promise.all([
		tx.language.findMany(),
		tx.postLocale.findMany(),
		tx.postTranslation.findMany(),
		tx.postRevision.findMany(),
		tx.postRelease.findMany(),
		tx.postReleaseEntry.findMany(),
		tx.postPublicationEvent.findMany(),
		tx.postRevisionImage.findMany(),
		tx.postRevisionVideo.findMany(),
	])
	return {
		languages,
		postLocales,
		translations,
		revisions,
		releases,
		releaseEntries,
		events,
		revisionImages,
		revisionVideos,
	}
}

function assertSameHash(expected: ExpectedBackfill, actual: V2State) {
	const expectedProjection = tableProjection(expected)
	const actualProjection = tableProjection(actual)
	for (const table of Object.keys(expectedProjection)) {
		const expectedRows = expectedProjection[table] ?? []
		const actualRows = actualProjection[table] ?? []
		if (expectedRows.length !== actualRows.length) {
			throw new Error(
				`Reconciliation verification failed for ${table}: expected ${expectedRows.length} rows, found ${actualRows.length}.`,
			)
		}
		if (stableHash(expectedRows) !== stableHash(actualRows)) {
			throw new Error(`Reconciliation verification hash mismatch for ${table}.`)
		}
	}
	return {
		counts: Object.fromEntries(
			Object.entries(expectedProjection).map(([table, rows]) => [
				table,
				rows.length,
			]),
		),
		hash: stableHash(expectedProjection),
	}
}

async function reconcile() {
	const marker = await db.publicationCutover.findUnique({
		where: { id: 1 },
		select: { isReconciled: true },
	})
	if (!marker) {
		throw new Error(
			'PublicationCutover marker is missing; apply the additive migration first.',
		)
	}
	if (marker.isReconciled) {
		throw new Error(
			'PublicationCutover is already reconciled; refusing a second cutover run.',
		)
	}
	const posts = await loadPosts(db)
	const beforeSourceHash = sourceHash(posts)
	const beforeState = await loadV2State(db)
	assertNoV2AuthoredData(posts, beforeState)

	const result = await db.$transaction(async (tx: any) => {
		const frozenMarker = await tx.publicationCutover.findUnique({
			where: { id: 1 },
			select: { isReconciled: true },
		})
		if (!frozenMarker || frozenMarker.isReconciled) {
			throw new Error(
				'PublicationCutover changed before reconciliation; retry with the V2 flag disabled.',
			)
		}
		const frozenPosts = await loadPosts(tx)
		if (sourceHash(frozenPosts) !== beforeSourceHash) {
			throw new Error(
				'Legacy Post data changed before reconciliation began; retry during a write freeze.',
			)
		}
		const frozenState = await loadV2State(tx)
		assertNoV2AuthoredData(frozenPosts, frozenState)
		const expected = buildExpectedBackfill(
			frozenPosts,
			await loadMediaCatalog(tx),
		)

		await tx.postPublicationEvent.deleteMany()
		await tx.postReleaseEntry.deleteMany()
		await tx.postRevisionImage.deleteMany()
		await tx.postRevisionVideo.deleteMany()
		await tx.postRelease.deleteMany()
		await tx.postRevision.deleteMany()
		await tx.postTranslation.deleteMany()
		await tx.postLocale.deleteMany()

		await tx.language.update({
			where: { locale: 'en' },
			data: {
				label: 'English',
				direction: 'ltr',
				enabled: true,
				requiredByDefault: true,
			},
		})
		for (const row of expected.postLocales)
			await tx.postLocale.create({ data: row })
		for (const row of expected.translations)
			await tx.postTranslation.create({ data: row })
		for (const row of expected.revisions)
			await tx.postRevision.create({ data: row })
		for (const row of expected.releases)
			await tx.postRelease.create({ data: row })
		for (const row of expected.releaseEntries)
			await tx.postReleaseEntry.create({ data: row })
		for (const row of expected.events)
			await tx.postPublicationEvent.create({ data: row })
		for (const row of expected.revisionImages)
			await tx.postRevisionImage.create({ data: row })
		for (const row of expected.revisionVideos)
			await tx.postRevisionVideo.create({ data: row })

		const afterPosts = await loadPosts(tx)
		if (sourceHash(afterPosts) !== beforeSourceHash) {
			throw new Error(
				'Legacy Post data changed during reconciliation; transaction rolled back.',
			)
		}
		const afterState = await loadV2State(tx)
		const verification = assertSameHash(expected, afterState)
		const reconciledAt = new Date()
		const marked = await tx.publicationCutover.updateMany({
			where: { id: 1, isReconciled: false },
			data: { isReconciled: true, reconciledAt },
		})
		if (marked.count !== 1) {
			throw new Error(
				'PublicationCutover marker could not be claimed; transaction rolled back.',
			)
		}
		return {
			sourceHash: beforeSourceHash,
			reconciledAt,
			mediaIssues: expected.mediaIssues,
			...verification,
		}
	}, transactionOptions)

	console.log(JSON.stringify({ ok: true, ...result }, null, 2))
}

async function backfillRevisionMedia() {
	const result = await prisma.$transaction(async (tx) => {
		const marker = await tx.publicationCutover.findUnique({
			where: { id: 1 },
			select: { isReconciled: true },
		})
		if (!marker?.isReconciled) {
			throw new Error(
				'Run the full reconciliation before backfilling revision media.',
			)
		}
		const [revisions, assets] = await Promise.all([
			tx.postRevision.findMany({
				select: { id: true, postId: true, content: true, previewImageId: true },
				orderBy: { id: 'asc' },
			}),
			loadMediaCatalog(tx),
		])
		const { revisionImages, revisionVideos, mediaIssues } = buildRevisionMedia(
			revisions,
			assets,
		)
		for (const row of revisionImages) {
			await tx.postRevisionImage.upsert({
				where: { revisionId_imageId_kind: row },
				create: row,
				update: {},
			})
		}
		for (const row of revisionVideos) {
			await tx.postRevisionVideo.upsert({
				where: { revisionId_videoId: row },
				create: row,
				update: {},
			})
		}
		return {
			revisionsScanned: revisions.length,
			imageReferences: revisionImages.length,
			videoReferences: revisionVideos.length,
			mediaIssues,
		}
	}, transactionOptions)
	console.log(JSON.stringify({ ok: true, ...result }, null, 2))
}

export async function main(argv = process.argv.slice(2)) {
	const mediaOnly = argv.includes('--backfill-media')
	if (!argv.includes('--write-freeze') || argv.length !== (mediaOnly ? 2 : 1)) {
		throw new Error(
			'Use --write-freeze for reconciliation or --write-freeze --backfill-media for media only.',
		)
	}
	if (!mediaOnly && process.env.FRAGMENTS_PUBLICATION_V2 === 'true') {
		throw new Error(
			'Refusing reconciliation while FRAGMENTS_PUBLICATION_V2=true.',
		)
	}
	try {
		if (mediaOnly) await backfillRevisionMedia()
		else await reconcile()
	} finally {
		await prisma.$disconnect()
	}
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
	main().catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : error)
		process.exitCode = 1
	})
}
