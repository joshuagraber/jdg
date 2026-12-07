import { createHash } from 'node:crypto'
import { prisma } from '#app/utils/db.server.ts'
import { assertPublicationV2CutoverReady } from '#app/utils/publication-cutover.server.ts'

export const DEFAULT_PUBLICATION_LOCALE = 'en'

export type PublicFragment = {
	id: string
	title: string
	slug: string
	content: string
	description: string | null
	previewTitle: string | null
	previewDescription: string | null
	previewImageId: string | null
	previewImage: { s3Key: string | null } | null
	publishAt: Date
	eventId: string
	releaseId: string
	revisionId: string
	locale: string
	/** Effective timestamp of the event, used for cache versioning. */
	eventEffectiveAt: Date
}

export type PublicPublicationVersion = {
	fragments: PublicFragment[]
	count: number
	fingerprint: string
	latestEffectiveAt: Date | null
	nextEffectiveAt: Date | null
}

export type PublicFragmentAlternate = {
	locale: string
	slug: string
}

export type PublicLanguage = {
	locale: string
	label: string
	direction: string
}

export function isPublicationV2Enabled() {
	return process.env.FRAGMENTS_PUBLICATION_V2 === 'true'
}

export async function getAvailablePublicLanguages(
	now = new Date(),
): Promise<PublicLanguage[]> {
	const languages = await prisma.language.findMany({
		where: { releaseEntries: { some: {} } },
		orderBy: { locale: 'asc' },
		select: { locale: true, label: true, direction: true },
	})
	const available = await Promise.all(
		languages.map(async (language) =>
			(await getPublicFragmentSlugs({ locale: language.locale, now })).length
				? language
				: null,
		),
	)
	return available.filter(
		(language): language is PublicLanguage => language !== null,
	)
}

const revisionSelect = {
	id: true,
	postId: true,
	locale: true,
	title: true,
	slug: true,
	content: true,
	description: true,
	previewTitle: true,
	previewDescription: true,
	previewImageId: true,
	previewImage: { select: { s3Key: true } },
} as const

const activeEventOrder = [
	{ effectiveAt: 'desc' as const },
	// SQLite sorts NULL before non-NULL in ascending order. This makes an
	// unpublish event win deterministic ties at the same effective timestamp.
	{ releaseId: 'asc' as const },
	{ createdAt: 'desc' as const },
	{ id: 'desc' as const },
]

async function findCurrentPosts({
	now,
	locale,
	slug,
}: {
	now: Date
	locale: string
	slug?: string
}) {
	await assertPublicationV2CutoverReady()
	const effectiveEvents = { effectiveAt: { lte: now }, canceledAt: null }
	return prisma.post.findMany({
		where: {
			archivedAt: null,
			publicationEvents: {
				some: {
					...effectiveEvents,
					...(slug === undefined
						? {}
						: {
								release: { entries: { some: { locale, revision: { slug } } } },
							}),
				},
			},
		},
		select: {
			id: true,
			publicationEvents: {
				where: effectiveEvents,
				orderBy: activeEventOrder,
				take: 1,
				select: {
					id: true,
					effectiveAt: true,
					releaseId: true,
					createdAt: true,
					release: {
						select: {
							entries: {
								where: { locale },
								take: 1,
								select: {
									required: true,
									publishedAt: true,
									revision: { select: revisionSelect },
								},
							},
						},
					},
				},
			},
		},
	})
}

function toPublicFragment(
	post: Awaited<ReturnType<typeof findCurrentPosts>>[number],
): PublicFragment | null {
	const event = post.publicationEvents[0]
	const entry = event?.release?.entries[0]
	const revision = entry?.revision
	if (!event?.releaseId || !revision) return null

	return {
		id: post.id,
		title: revision.title,
		slug: revision.slug,
		content: revision.content,
		description: revision.description,
		previewTitle: revision.previewTitle,
		previewDescription: revision.previewDescription,
		previewImageId: revision.previewImageId,
		previewImage: revision.previewImage,
		publishAt: entry.publishedAt,
		eventId: event.id,
		releaseId: event.releaseId,
		revisionId: revision.id,
		locale: revision.locale,
		eventEffectiveAt: event.effectiveAt,
	}
}

export async function getPublicFragments({
	locale = DEFAULT_PUBLICATION_LOCALE,
	now = new Date(),
}: {
	locale?: string
	now?: Date
} = {}) {
	const posts = await findCurrentPosts({ now, locale })
	return posts
		.map(toPublicFragment)
		.filter((post): post is PublicFragment => Boolean(post))
		.sort(
			(a, b) =>
				b.publishAt.getTime() - a.publishAt.getTime() ||
				b.eventId.localeCompare(a.eventId),
		)
}

export async function getPublicFragmentBySlug({
	slug,
	locale = DEFAULT_PUBLICATION_LOCALE,
	now = new Date(),
}: {
	slug: string
	locale?: string
	now?: Date
}) {
	const fragment = await resolvePublicFragmentSlug({ slug, locale, now })
	return fragment?.slug === slug ? fragment : null
}

/** Resolve a current slug or one used by a past, non-canceled publication. */
export async function resolvePublicFragmentSlug({
	slug,
	locale = DEFAULT_PUBLICATION_LOCALE,
	now = new Date(),
}: {
	slug: string
	locale?: string
	now?: Date
}) {
	const posts = await findCurrentPosts({ slug, locale, now })
	const fragments = posts.map(toPublicFragment).filter((post) => post !== null)
	return (
		fragments.find((fragment) => fragment.slug === slug) ??
		(fragments.length === 1 ? fragments[0]! : null)
	)
}

/**
 * Return only translations captured by the same immutable release as the
 * rendered revision. Working translations and future releases are excluded by
 * construction because callers pass the current publication's releaseId.
 */
export async function getPublicFragmentAlternates({
	releaseId,
}: {
	releaseId: string
}): Promise<PublicFragmentAlternate[]> {
	const release = await prisma.postRelease.findUnique({
		where: { id: releaseId },
		select: {
			entries: {
				select: {
					locale: true,
					revision: { select: { slug: true } },
				},
			},
		},
	})
	return (release?.entries ?? []).map((entry) => ({
		locale: entry.locale,
		slug: entry.revision.slug,
	}))
}

export async function getPublicPublicationVersion({
	locale = DEFAULT_PUBLICATION_LOCALE,
	now = new Date(),
}: {
	locale?: string
	now?: Date
} = {}): Promise<PublicPublicationVersion> {
	const [fragments, nextEvent] = await Promise.all([
		getPublicFragments({ locale, now }),
		prisma.postPublicationEvent.findFirst({
			where: { effectiveAt: { gt: now }, canceledAt: null },
			orderBy: [
				{ effectiveAt: 'asc' },
				{ releaseId: 'asc' },
				{ createdAt: 'desc' },
				{ id: 'desc' },
			],
			select: { id: true, effectiveAt: true },
		}),
	])
	const fingerprint = createHash('sha256')
		.update(
			[
				...fragments
					.map(
						(fragment) =>
							`${fragment.id}:${fragment.eventId}:${fragment.revisionId}:${fragment.eventEffectiveAt.toISOString()}:${fragment.publishAt.toISOString()}`,
					)
					.sort(),
				nextEvent
					? `next:${nextEvent.id}:${nextEvent.effectiveAt.toISOString()}`
					: 'next:none',
			].join('|'),
		)
		.digest('hex')

	return {
		fragments,
		count: fragments.length,
		fingerprint,
		latestEffectiveAt: fragments[0]?.eventEffectiveAt ?? null,
		nextEffectiveAt: nextEvent?.effectiveAt ?? null,
	}
}

export async function getPublicPublicationVersionForSlug({
	slug,
	locale = DEFAULT_PUBLICATION_LOCALE,
	now = new Date(),
}: {
	slug: string
	locale?: string
	now?: Date
}) {
	const current = await resolvePublicFragmentSlug({ slug, locale, now })
	if (current?.slug !== slug)
		return { current, nextEventId: null, nextEffectiveAt: null }

	const nextEvent = await prisma.postPublicationEvent.findFirst({
		where: {
			postId: current.id,
			effectiveAt: { gt: now },
			canceledAt: null,
		},
		orderBy: [
			{ effectiveAt: 'asc' },
			{ releaseId: 'asc' },
			{ createdAt: 'desc' },
			{ id: 'desc' },
		],
		select: { id: true, effectiveAt: true },
	})
	return {
		current,
		nextEventId: nextEvent?.id ?? null,
		nextEffectiveAt: nextEvent?.effectiveAt ?? null,
	}
}

export async function getPublicFragmentSlugs({
	locale = DEFAULT_PUBLICATION_LOCALE,
	now = new Date(),
}: {
	locale?: string
	now?: Date
} = {}) {
	const fragments = await getPublicFragments({ locale, now })
	return fragments.map(({ slug }) => slug)
}
