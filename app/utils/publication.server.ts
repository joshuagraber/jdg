import { compile } from '@mdx-js/mdx'
import { type Prisma } from '@prisma/client'
import { type Program } from 'estree'
import matter from 'gray-matter'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import { mdxComponents } from '#app/components/mdx/index.tsx'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server.ts'
import { assertPublicationV2CutoverReady } from '#app/utils/publication-cutover.server.ts'
import {
	collectManagedMedia,
	mediaAssetSelect,
	mediaVideoAssetSelect,
	resolveMediaManifest,
} from '#app/utils/publication-media.server.ts'
import { getScheduleInstants } from '#app/utils/publication-time.ts'

/** A translation payload accepted by the editor and by the publication service. */
export type TranslationInput = {
	title: string
	slug: string | null
	content: string
	description?: string | null
	previewTitle?: string | null
	previewDescription?: string | null
	previewImageId?: string | null
}

export type SaveWorkingTranslationArgs = {
	postId: string
	locale: string
	expectedVersion: number
	data: TranslationInput
}

export type CreatePublicationArgs = {
	postId: string
	createdById: string
	effectiveAt?: Date
	/** Optional explicit set. Required locales are always added to this set. */
	locales?: string[]
	/** If provided, every working copy included in the release must have a matching version. */
	expectedVersions?: Record<string, number>
	/** A stable receipt for a retried first publication from the Create form. */
	creationReceipt?: { id: string; requestedAt: Date }
}

export class PublicationValidationError extends Error {
	readonly code = 'publication_validation'

	constructor(message: string) {
		super(message)
		this.name = 'PublicationValidationError'
	}
}

export class PublicationConflictError extends Error {
	readonly code = 'publication_conflict'

	constructor(
		message = i18n._('The translation changed while you were editing it.'),
	) {
		super(message)
		this.name = 'PublicationConflictError'
	}
}

type LanguagePolicy = {
	locale: string
	enabled: boolean
	requiredByDefault: boolean
}

type PostLocalePolicy = {
	locale: string
	requiredOverride?: boolean | null
}

/** Normalize locale keys at the service boundary while preserving BCP-47 casing. */
export function normalizeLocale(value: string): string {
	try {
		return Intl.getCanonicalLocales(value.trim().replaceAll('_', '-'))[0] ?? ''
	} catch (error) {
		if (error instanceof RangeError) return ''
		throw error
	}
}

export function parseScheduleTime(
	value: string,
	timeZone: string,
	now = new Date(),
) {
	const [instant, duplicate] = getScheduleInstants(value, timeZone)
	if (!instant) {
		throw new PublicationValidationError(
			i18n._('Enter a valid scheduled publication time in your time zone.'),
		)
	}
	if (duplicate) {
		throw new PublicationValidationError(
			i18n._(
				'That time occurs twice in your time zone. Choose a different time.',
			),
		)
	}
	if (instant <= now) {
		throw new PublicationValidationError(
			i18n._('Scheduled publication must be in the future.'),
		)
	}
	return instant
}

/**
 * Calculate required locales without consulting the database. Keeping this pure
 * makes the policy easy to exercise independently of Prisma.
 */
export function requiredLocalesFromPolicy(
	languages: LanguagePolicy[],
	postLocales: PostLocalePolicy[],
): string[] {
	const overrides = new Map(
		postLocales.map((item) => [
			normalizeLocale(item.locale),
			item.requiredOverride,
		]),
	)
	return languages
		.filter((language) => language.enabled)
		.filter((language) => {
			const override = overrides.get(normalizeLocale(language.locale))
			// A site-required language cannot be made optional on one post. An
			// override only opts a post into a language that is optional by default.
			return language.requiredByDefault || override === true
		})
		.map((language) => normalizeLocale(language.locale))
		.sort()
}

function normalizeTranslation(data: TranslationInput): TranslationInput {
	const normalized = {
		title: data.title.trim(),
		slug: data.slug?.trim() || null,
		content: data.content,
		description: data.description ?? null,
		previewTitle: data.previewTitle ?? null,
		previewDescription: data.previewDescription ?? null,
		previewImageId: data.previewImageId ?? null,
	}
	return normalized
}

function validateMdxReferences() {
	return (program: Program) => {
		for (const declaration of program.body) {
			if (
				declaration.type === 'VariableDeclaration' &&
				declaration.declarations.some(
					({ id }) => id.type === 'Identifier' && id.name === '_importMetaUrl',
				)
			) {
				throw new Error(
					i18n._('The fragment renderer does not support MDX imports.'),
				)
			}
			// MDX emits guards for external JSX references in its content function.
			if (
				declaration.type !== 'FunctionDeclaration' ||
				declaration.id?.name !== '_createMdxContent'
			)
				continue
			for (const statement of declaration.body.body) {
				if (
					statement.type !== 'IfStatement' ||
					statement.consequent.type !== 'ExpressionStatement'
				)
					continue
				const call = statement.consequent.expression
				if (
					call.type !== 'CallExpression' ||
					call.callee.type !== 'Identifier' ||
					call.callee.name !== '_missingMdxReference'
				)
					continue
				const reference = call.arguments[0]
				if (
					reference?.type === 'Literal' &&
					typeof reference.value === 'string' &&
					!Object.hasOwn(mdxComponents, reference.value)
				) {
					throw new Error(
						i18n._('Unknown component {component}.', {
							component: `<${reference.value}>`,
						}),
					)
				}
			}
		}
	}
}

async function assertCompleteTranslation(
	data: TranslationInput,
	locale: string,
) {
	if (!data.title.trim())
		throw new PublicationValidationError(
			i18n._('A title is required for {locale}.', { locale }),
		)
	if (!data.slug)
		throw new PublicationValidationError(
			i18n._('A slug is required for {locale}.', { locale }),
		)
	if (
		!/^[\p{L}\p{M}\p{N}._~-]+$/u.test(data.slug) ||
		/^\.{1,2}$/.test(data.slug)
	) {
		throw new PublicationValidationError(
			i18n._(
				'Use letters, numbers, periods, hyphens, underscores, or tildes in the {locale} slug.',
				{ locale },
			),
		)
	}
	try {
		const { content } = matter(data.content)
		if (!content.trim()) {
			throw new PublicationValidationError(
				i18n._('Content is required for {locale}.', { locale }),
			)
		}
		let media: ReturnType<typeof collectManagedMedia> = []
		// Use the renderer's syntax without running link previews or media lookups.
		await compile(content, {
			outputFormat: 'function-body',
			remarkPlugins: [
				remarkGfm,
				remarkDirective,
				() => (tree) => {
					media = collectManagedMedia(tree)
				},
			],
			recmaPlugins: [validateMdxReferences],
		})
		return media
	} catch (error) {
		if (error instanceof PublicationValidationError) throw error
		const reason =
			error instanceof Error ? error.message : i18n._('Check the MDX syntax.')
		throw new PublicationValidationError(
			i18n._('Fix the {locale} content before publishing. {reason}', {
				locale,
				reason,
			}),
		)
	}
}

// The generated Prisma client is updated by the schema migration agent. Keeping
// this local alias lets this service be typechecked during that transition.
const db = prisma as any

export async function assertPublicationSlugAvailable(
	tx: Pick<Prisma.TransactionClient, 'postRevision'>,
	{
		locale,
		slug,
		postId,
	}: { locale: string; slug: string | null; postId: string },
) {
	if (!slug) return
	const reserved = await tx.postRevision.findFirst({
		where: { locale, slug, postId: { not: postId } },
		select: { id: true },
	})
	if (reserved) {
		throw new PublicationValidationError(
			i18n._(
				'The {locale} URL is already reserved by another post. Choose a different slug.',
				{ locale },
			),
		)
	}
}

/** Save only the working copy. It never changes a revision or the live release. */
export async function saveWorkingTranslation({
	postId,
	locale: rawLocale,
	expectedVersion,
	data,
}: SaveWorkingTranslationArgs) {
	await assertPublicationV2CutoverReady()
	const locale = normalizeLocale(rawLocale)
	if (!locale)
		throw new PublicationValidationError(i18n._('A locale is required.'))
	if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
		throw new PublicationValidationError(
			i18n._('{field} must be a non-negative integer.', {
				field: 'expectedVersion',
			}),
		)
	}
	const translation = normalizeTranslation(data)

	return db.$transaction(async (tx: any) => {
		const language = await tx.language.findUnique({ where: { locale } })
		if (!language || !language.enabled) {
			throw new PublicationValidationError(
				i18n._('Locale {locale} is not enabled.', { locale }),
			)
		}

		const existing = await tx.postTranslation.findUnique({
			where: { postId_locale: { postId, locale } },
		})
		if ((existing?.version ?? 0) !== expectedVersion)
			throw new PublicationConflictError()
		await assertPublicationSlugAvailable(tx, {
			locale,
			slug: translation.slug,
			postId,
		})
		if (!existing) {
			return tx.postTranslation.create({
				data: { postId, locale, version: 1, ...translation },
			})
		}

		const updated = await tx.postTranslation.updateMany({
			where: { id: existing.id, version: expectedVersion },
			data: { ...translation, version: { increment: 1 } },
		})
		if (updated.count !== 1) throw new PublicationConflictError()
		return tx.postTranslation.findUnique({ where: { id: existing.id } })
	})
}

async function publicationLocales(tx: any, postId: string) {
	const [languages, postLocales] = await Promise.all([
		tx.language.findMany(),
		tx.postLocale.findMany({ where: { postId } }),
	])
	const requiredLocales = requiredLocalesFromPolicy(languages, postLocales)
	return { languages, requiredLocales }
}

async function currentEvent(tx: any, postId: string, now = new Date()) {
	return tx.postPublicationEvent.findFirst({
		where: { postId, canceledAt: null, effectiveAt: { lte: now } },
		orderBy: [
			{ effectiveAt: 'desc' },
			{ releaseId: 'asc' },
			{ createdAt: 'desc' },
			{ id: 'desc' },
		],
		include: {
			release: { include: { entries: { include: { revision: true } } } },
		},
	})
}

/**
 * Snapshot the selected working translations into one immutable release and
 * append one effective-dated event. The whole operation is one transaction.
 */
export async function publishPost({
	postId,
	createdById,
	effectiveAt: requestedEffectiveAt,
	locales,
	expectedVersions,
	creationReceipt,
}: CreatePublicationArgs) {
	await assertPublicationV2CutoverReady()
	if (
		requestedEffectiveAt &&
		!Number.isFinite(requestedEffectiveAt.getTime())
	) {
		throw new PublicationValidationError(
			i18n._('Enter a valid publication time.'),
		)
	}
	const requested = locales?.map(normalizeLocale)
	if (requested?.includes('')) {
		throw new PublicationValidationError(
			i18n._('Enter a valid publication locale.'),
		)
	}
	const versions = new Map(
		Object.entries(expectedVersions ?? {}).map(([locale, version]) => [
			normalizeLocale(locale),
			version,
		]),
	)
	return db.$transaction(async (tx: any) => {
		if (creationReceipt) {
			const receipt = await tx.postPublicationEvent.findUnique({
				where: { id: creationReceipt.id },
				include: { release: { include: { entries: true } } },
			})
			if (receipt) {
				const { release, ...event } = receipt
				if (
					event.postId !== postId ||
					event.createdById !== createdById ||
					!release
				) {
					throw new PublicationValidationError(
						i18n._('This publication receipt is unavailable.'),
					)
				}
				const wasScheduled = event.effectiveAt > event.createdAt
				const scheduleRequested = Boolean(requestedEffectiveAt)
				if (
					wasScheduled !== scheduleRequested ||
					(wasScheduled &&
						event.effectiveAt.getTime() !== requestedEffectiveAt?.getTime())
				) {
					throw new PublicationConflictError(
						i18n._(
							'This creation request already saved a different publication.',
						),
					)
				}
				const requiredLocales = release.entries
					.filter((entry: { required: boolean }) => entry.required)
					.map((entry: { locale: string }) => entry.locale)
				return { release, event, requiredLocales }
			}
		}
		const post = await tx.post.findUnique({
			where: { id: postId },
			select: { archivedAt: true },
		})
		if (!post)
			throw new PublicationValidationError(i18n._('Post was not found.'))
		if (post.archivedAt) {
			throw new PublicationValidationError(
				i18n._('Archived posts cannot be published.'),
			)
		}

		// A new release replaces the pending schedule, including when moved later.
		const now = new Date()
		const effectiveAt = requestedEffectiveAt ?? now
		await tx.postPublicationEvent.updateMany({
			where: { postId, canceledAt: null, effectiveAt: { gt: now } },
			data: { canceledAt: now },
		})
		const policy = await publicationLocales(tx, postId)
		const translations = await tx.postTranslation.findMany({
			where: { postId },
		})
		const required = new Set(policy.requiredLocales)
		// Publishing a required locale snapshots all required working copies.
		// During an optional-only update, reuse the live revisions where possible.
		const snapshotLocales = new Set(requested)
		if (!requested || requested.some((locale) => required.has(locale))) {
			for (const locale of required) snapshotLocales.add(locale)
		}
		const selected = new Set([...required, ...snapshotLocales])
		const enabled = new Set(
			policy.languages
				.filter((language: LanguagePolicy) => language.enabled)
				.map((language: LanguagePolicy) => normalizeLocale(language.locale)),
		)
		// A later release must not silently remove an optional locale that is
		// already live. The release is a complete snapshot of the live set.
		const liveEvent = await currentEvent(tx, postId, effectiveAt)
		const inheritedLive = new Set<string>()
		const inheritedRevisions = new Map<string, any>()
		const publishedAtByLocale = new Map<string, Date>()
		for (const entry of liveEvent?.release?.entries ?? []) {
			const locale = normalizeLocale(entry.locale)
			inheritedLive.add(locale)
			inheritedRevisions.set(locale, entry.revision)
			publishedAtByLocale.set(locale, entry.publishedAt)
			selected.add(locale)
		}
		for (const locale of selected) {
			if (
				!enabled.has(locale) &&
				(!inheritedLive.has(locale) || snapshotLocales.has(locale))
			) {
				throw new PublicationValidationError(
					i18n._('Locale {locale} is not enabled.', { locale }),
				)
			}
		}

		const byLocale = new Map<string, TranslationInput & { version: number }>(
			translations.map((translation: any) => [
				normalizeLocale(translation.locale),
				translation,
			]),
		)
		const mediaByLocale = new Map<
			string,
			ReturnType<typeof resolveMediaManifest>
		>()
		for (const locale of selected) {
			if (inheritedRevisions.has(locale) && !snapshotLocales.has(locale)) {
				// Keep the existing public revision for locales outside this update.
				continue
			}
			const translation = byLocale.get(locale)
			if (!translation) {
				throw new PublicationValidationError(
					i18n._('Translation {locale} is required before publishing.', {
						locale,
					}),
				)
			}
			if (expectedVersions && translation.version !== versions.get(locale)) {
				throw new PublicationConflictError(
					i18n._(
						'The {locale} translation changed before it could be published.',
						{ locale },
					),
				)
			}
			const references = await assertCompleteTranslation(translation, locale)
			const imageWhere = references
				.filter(({ type }) => type === 'image')
				.map(({ field, value }) => ({ [field]: value }))
			if (translation.previewImageId)
				imageWhere.push({ id: translation.previewImageId })
			const videoWhere = references
				.filter(({ type }) => type === 'video')
				.map(({ field, value }) => ({ [field]: value }))
			const [images, videos] = await Promise.all([
				imageWhere.length
					? tx.postImage.findMany({
							where: { OR: imageWhere },
							select: mediaAssetSelect,
						})
					: [],
				videoWhere.length
					? tx.postVideo.findMany({
							where: { OR: videoWhere },
							select: mediaVideoAssetSelect,
						})
					: [],
			])
			const manifest = resolveMediaManifest(
				references,
				translation.previewImageId,
				images,
				videos,
			)
			if (manifest.issues.length) {
				throw new PublicationValidationError(
					i18n._('Fix the {locale} media before publishing. {issues}', {
						locale,
						issues: manifest.issues.join(' '),
					}),
				)
			}
			mediaByLocale.set(locale, manifest)
			await assertPublicationSlugAvailable(tx, {
				locale,
				slug: translation.slug,
				postId,
			})
		}
		if (!selected.size) {
			throw new PublicationValidationError(
				i18n._('At least one translation is required before publishing.'),
			)
		}

		const release = await tx.postRelease.create({
			data: { postId, createdById },
		})
		for (const locale of [...selected].sort()) {
			const translation = byLocale.get(locale)
			const inheritedRevision = inheritedRevisions.get(locale)
			if (inheritedRevision && !snapshotLocales.has(locale)) {
				await tx.postReleaseEntry.create({
					data: {
						releaseId: release.id,
						locale,
						revisionId: inheritedRevision.id,
						required: required.has(locale),
						publishedAt:
							publishedAtByLocale.get('en') ??
							publishedAtByLocale.get(locale) ??
							effectiveAt,
					},
				})
				continue
			}
			if (!translation)
				throw new PublicationValidationError(
					i18n._('Translation {locale} is missing.', { locale }),
				)
			const media = mediaByLocale.get(locale)
			const revision = await tx.postRevision.upsert({
				where: {
					postId_locale_sourceVersion: {
						postId,
						locale,
						sourceVersion: translation.version,
					},
				},
				create: {
					postId,
					locale,
					sourceVersion: translation.version,
					title: translation.title,
					slug: translation.slug,
					content: translation.content,
					description: translation.description,
					previewTitle: translation.previewTitle,
					previewDescription: translation.previewDescription,
					previewImageId: translation.previewImageId,
					createdById,
					...(media?.images.length ? { images: { create: media.images } } : {}),
					...(media?.videos.length ? { videos: { create: media.videos } } : {}),
				},
				update: {},
			})
			await tx.postReleaseEntry.create({
				data: {
					releaseId: release.id,
					locale,
					revisionId: revision.id,
					required: required.has(locale),
					publishedAt:
						publishedAtByLocale.get('en') ??
						publishedAtByLocale.get(locale) ??
						effectiveAt,
				},
			})
		}
		if (liveEvent?.effectiveAt?.getTime() === effectiveAt.getTime()) {
			// A replacement at the same instant must supersede every older event tied there.
			await tx.postPublicationEvent.updateMany({
				where: { postId, canceledAt: null, effectiveAt },
				data: { canceledAt: now },
			})
		}
		const event = await tx.postPublicationEvent.create({
			data: {
				postId,
				releaseId: release.id,
				effectiveAt,
				createdById,
				...(creationReceipt
					? {
							id: creationReceipt.id,
							// An immediate request starts when its event becomes effective.
							createdAt: requestedEffectiveAt
								? creationReceipt.requestedAt
								: effectiveAt,
						}
					: {}),
			},
		})
		return { release, event, requiredLocales: policy.requiredLocales }
	})
}

export async function schedulePost(args: CreatePublicationArgs) {
	return publishPost(args)
}

/** Append a timeline event that makes the post unpublished at effectiveAt. */
export async function unpublishPost({
	postId,
	createdById,
	effectiveAt = new Date(),
}: Omit<CreatePublicationArgs, 'locales' | 'creationReceipt'>) {
	await assertPublicationV2CutoverReady()
	return db.$transaction(async (tx: any) => {
		// An immediate unpublish must not be followed by an already scheduled
		// release. A scheduled unpublish cancels releases at and after its time.
		await tx.postPublicationEvent.updateMany({
			where: { postId, canceledAt: null, effectiveAt: { gte: effectiveAt } },
			data: { canceledAt: new Date() },
		})
		return tx.postPublicationEvent.create({
			data: { postId, releaseId: null, effectiveAt, createdById },
		})
	})
}

/** Cancel only a future event; the active release remains untouched. */
export async function cancelScheduledPublication(
	eventId: string,
	now = new Date(),
) {
	await assertPublicationV2CutoverReady()
	const event = await db.postPublicationEvent.findUnique({
		where: { id: eventId },
	})
	if (!event)
		throw new PublicationValidationError(
			i18n._('Publication event was not found.'),
		)
	if (event.effectiveAt <= now) {
		throw new PublicationValidationError(
			i18n._('Only future publication events can be canceled.'),
		)
	}
	const result = await db.postPublicationEvent.updateMany({
		where: { id: eventId, canceledAt: null },
		data: { canceledAt: now },
	})
	if (result.count !== 1)
		throw new PublicationConflictError(
			i18n._('Publication event was already canceled.'),
		)
	return db.postPublicationEvent.findUnique({ where: { id: eventId } })
}

/** Resolve the event effective at a point in time. A latest unpublish wins. */
export async function getCurrentRelease(postId: string, now = new Date()) {
	await assertPublicationV2CutoverReady()
	const post = await db.post.findUnique({
		where: { id: postId },
		select: { archivedAt: true },
	})
	if (!post || post.archivedAt) return null
	const event = await currentEvent(db, postId, now)
	if (!event || !event.release) return null
	return { event, release: event.release }
}

export async function getPublishedTranslation(
	postId: string,
	locale: string,
	now = new Date(),
) {
	const current = await getCurrentRelease(postId, now)
	if (!current) return null
	const entry = current.release.entries.find(
		(item: any) => normalizeLocale(item.locale) === normalizeLocale(locale),
	)
	return entry ? { ...current, entry, revision: entry.revision } : null
}

/** Resolve a public URL against the same deterministic event ordering. */
export async function getPublishedTranslationBySlug(
	locale: string,
	slug: string,
	now = new Date(),
) {
	await assertPublicationV2CutoverReady()
	const events = await db.postPublicationEvent.findMany({
		where: {
			canceledAt: null,
			effectiveAt: { lte: now },
			post: { archivedAt: null },
		},
		orderBy: [
			{ effectiveAt: 'desc' },
			{ releaseId: 'asc' },
			{ createdAt: 'desc' },
			{ id: 'desc' },
		],
		include: {
			release: { include: { entries: { include: { revision: true } } } },
		},
	})
	const normalized = normalizeLocale(locale)
	const seenPosts = new Set<string>()
	for (const event of events) {
		// Events are ordered newest-first. Once a post has an effective event,
		// older releases for that post are no longer visible, even if their old
		// revision happens to use the requested slug.
		if (seenPosts.has(event.postId)) continue
		seenPosts.add(event.postId)
		if (!event.release) continue
		const entry = event.release.entries.find(
			(item: any) =>
				normalizeLocale(item.locale) === normalized &&
				item.revision.slug === slug,
		)
		if (entry)
			return { event, release: event.release, entry, revision: entry.revision }
	}
	return null
}
