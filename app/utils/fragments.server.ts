import { redirect } from 'react-router'
import { cachified, cache } from '#app/utils/cache.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { compileMDX } from '#app/utils/mdx.server.ts'
import { getPostImageSource } from '#app/utils/misc.tsx'
import { getPublicFragmentPath } from '#app/utils/public-fragment-seo.ts'
import {
	DEFAULT_PUBLICATION_LOCALE,
	getPublicPublicationVersion,
	getPublicPublicationVersionForSlug,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'

const FRAGMENT_SLUG_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 365
const FRAGMENT_SLUG_CACHE_SWR_MS = 1000 * 60 * 60 * 24 * 30
const FRAGMENTS_INDEX_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 365
const FRAGMENTS_INDEX_CACHE_SWR_MS = 1000 * 60 * 60 * 24 * 30
const DEFAULT_INDEX_WARM_PAGE_COUNT = 3
const FRAGMENT_SLUG_CACHE_PREFIX = 'fragments:slug:v6'
const FRAGMENTS_INDEX_CACHE_PREFIX = 'fragments:index:v6'
const PUBLIC_FRAGMENT_SLUG_CACHE_PREFIX = 'fragments:slug:v6'
const PUBLIC_FRAGMENTS_INDEX_CACHE_PREFIX = 'fragments:index:v6'

async function getPublishedVersion(now: Date) {
	const [publishedVersion, scheduledVersion] = await Promise.all([
		prisma.post.aggregate({
			where: { publishAt: { not: null, lte: now } },
			_count: { _all: true },
			_max: { updatedAt: true },
		}),
		prisma.post.aggregate({
			where: { publishAt: { gt: now } },
			_min: { publishAt: true },
		}),
	])

	return {
		versionCount: publishedVersion._count._all,
		versionUpdatedAt: publishedVersion._max.updatedAt?.getTime() ?? 0,
		nextPublishAt: scheduledVersion._min.publishAt?.getTime() ?? 0,
	}
}

export function getFragmentsIndexCacheKey({
	top,
	skip,
	versionCount,
	versionUpdatedAt,
	nextPublishAt = 0,
}: {
	top: number
	skip: number
	versionCount: number
	versionUpdatedAt: number
	nextPublishAt?: number
}) {
	return `${FRAGMENTS_INDEX_CACHE_PREFIX}:top:${top}:skip:${skip}:count:${versionCount}:updatedAt:${versionUpdatedAt}:nextPublishAt:${nextPublishAt}`
}

export function getFragmentSlugCacheKey(
	slug: string,
	updatedAt: Date | number,
) {
	const updatedAtMs =
		updatedAt instanceof Date ? updatedAt.getTime() : updatedAt
	return `${FRAGMENT_SLUG_CACHE_PREFIX}:${slug}:updatedAt:${updatedAtMs}`
}

function getPublicFragmentSlugCacheKey({
	slug,
	locale,
	eventId,
	effectiveAt,
	publishedAt,
	nextEventId,
	nextEffectiveAt,
}: {
	slug: string
	locale: string
	eventId: string
	effectiveAt: Date | number
	publishedAt: Date
	nextEventId: string | null
	nextEffectiveAt: Date | number | null
}) {
	const effectiveAtMs =
		effectiveAt instanceof Date ? effectiveAt.getTime() : effectiveAt
	const nextEffectiveAtMs =
		nextEffectiveAt instanceof Date
			? nextEffectiveAt.getTime()
			: (nextEffectiveAt ?? 0)
	return `${PUBLIC_FRAGMENT_SLUG_CACHE_PREFIX}:${locale}:${slug}:event:${eventId}:effectiveAt:${effectiveAtMs}:publishedAt:${publishedAt.getTime()}:nextEvent:${nextEventId ?? 'none'}:nextEffectiveAt:${nextEffectiveAtMs}`
}

function getPublicFragmentsIndexCacheKey({
	top,
	skip,
	locale,
	versionCount,
	versionUpdatedAt,
	versionFingerprint,
	nextPublishAt,
}: {
	top: number
	skip: number
	locale: string
	versionCount: number
	versionUpdatedAt: number
	versionFingerprint: string
	nextPublishAt: number
}) {
	return `${PUBLIC_FRAGMENTS_INDEX_CACHE_PREFIX}:${locale}:top:${top}:skip:${skip}:count:${versionCount}:fingerprint:${versionFingerprint}:updatedAt:${versionUpdatedAt}:nextPublishAt:${nextPublishAt}`
}

export async function getCachedPublicFragmentBySlug({
	slug,
	locale = DEFAULT_PUBLICATION_LOCALE,
	url,
}: {
	slug: string
	locale?: string
	url?: URL
}) {
	const version = await getPublicPublicationVersionForSlug({ slug, locale })
	const post = version.current
	if (post?.slug !== slug) {
		const headers = { 'Cache-Control': 'no-store' }
		if (post && url) {
			throw redirect(getPublicFragmentPath(locale, post.slug) + url.search, {
				status: 302,
				headers,
			})
		}
		throw new Response('Not found', { status: 404, headers })
	}

	return cachified({
		key: getPublicFragmentSlugCacheKey({
			slug,
			locale,
			eventId: post.eventId,
			effectiveAt: post.eventEffectiveAt,
			publishedAt: post.publishAt,
			nextEventId: version.nextEventId,
			nextEffectiveAt: version.nextEffectiveAt,
		}),
		cache,
		ttl: FRAGMENT_SLUG_CACHE_TTL_MS,
		swr: FRAGMENT_SLUG_CACHE_SWR_MS,
		async getFreshValue() {
			const { code, previewUrls } = await compileMDX(post.content, {
				title: post.title,
			})
			const previewImageUrl = post.previewImageId
				? getPostImageSource(post.previewImageId, {
						s3Key: post.previewImage?.s3Key ?? null,
					})
				: null

			return {
				post: {
					...post,
					publishAt: post.publishAt.toISOString(),
				},
				code,
				previewUrls,
				previewImageUrl,
			}
		},
	})
}

export async function getCachedFragmentBySlug({
	slug,
	updatedAt,
	locale = DEFAULT_PUBLICATION_LOCALE,
}: {
	slug: string
	updatedAt?: Date | number
	locale?: string
}) {
	if (isPublicationV2Enabled()) {
		return getCachedPublicFragmentBySlug({ slug, locale })
	}

	return cachified({
		key: getFragmentSlugCacheKey(slug, updatedAt ?? 0),
		cache,
		ttl: FRAGMENT_SLUG_CACHE_TTL_MS,
		swr: FRAGMENT_SLUG_CACHE_SWR_MS,
		async getFreshValue() {
			const post = await prisma.post.findUnique({
				where: {
					slug,
					publishAt: { not: null, lte: new Date() },
				},
				select: {
					content: true,
					publishAt: true,
					title: true,
					description: true,
					previewTitle: true,
					previewDescription: true,
					slug: true,
					previewImageId: true,
					previewImage: {
						select: { s3Key: true },
					},
				},
			})

			if (!post) {
				throw new Response('Not found', { status: 404 })
			}

			const { code, previewUrls } = await compileMDX(post.content, {
				title: post.title,
			})
			const previewImageUrl = post.previewImageId
				? getPostImageSource(post.previewImageId, {
						s3Key: post.previewImage?.s3Key ?? null,
					})
				: null

			return {
				post: {
					...post,
					publishAt: post.publishAt?.toISOString() ?? null,
				},
				code,
				previewUrls,
				previewImageUrl,
			}
		},
	})
}

export async function warmPublishedFragment(slug: string) {
	if (isPublicationV2Enabled()) {
		return getCachedPublicFragmentBySlug({ slug })
	}

	const version = await prisma.post.findUnique({
		where: { slug },
		select: {
			updatedAt: true,
			publishAt: true,
		},
	})

	if (!version?.publishAt || version.publishAt > new Date()) return null

	return getCachedFragmentBySlug({
		slug,
		updatedAt: version.updatedAt,
	})
}

export async function getCachedFragmentsIndex({
	top,
	skip,
	locale = DEFAULT_PUBLICATION_LOCALE,
}: {
	top: number
	skip: number
	locale?: string
}) {
	if (isPublicationV2Enabled()) {
		const {
			fragments,
			count,
			fingerprint,
			latestEffectiveAt,
			nextEffectiveAt,
		} = await getPublicPublicationVersion({ locale })
		return cachified({
			key: getPublicFragmentsIndexCacheKey({
				top,
				skip,
				locale,
				versionCount: count,
				versionFingerprint: fingerprint,
				versionUpdatedAt: latestEffectiveAt?.getTime() ?? 0,
				nextPublishAt: nextEffectiveAt?.getTime() ?? 0,
			}),
			cache,
			ttl: FRAGMENTS_INDEX_CACHE_TTL_MS,
			swr: FRAGMENTS_INDEX_CACHE_SWR_MS,
			async getFreshValue() {
				const posts = fragments.slice(skip, skip + top)
				const postsWithMDX = await Promise.all(
					posts.map(async (post) => {
						const { code, frontmatter, previewUrls } = await compileMDX(
							post.content,
							{
								title: post.title,
							},
						)
						return {
							id: post.id,
							title: post.title,
							slug: post.slug,
							description: post.description,
							publishAt: post.publishAt.toISOString(),
							code,
							frontmatter,
							previewUrls,
						}
					}),
				)
				return { posts: postsWithMDX, total: count }
			},
		})
	}

	const now = new Date()
	const { versionCount, versionUpdatedAt, nextPublishAt } =
		await getPublishedVersion(now)

	return cachified({
		key: getFragmentsIndexCacheKey({
			top,
			skip,
			versionCount,
			versionUpdatedAt,
			nextPublishAt,
		}),
		cache,
		ttl: FRAGMENTS_INDEX_CACHE_TTL_MS,
		swr: FRAGMENTS_INDEX_CACHE_SWR_MS,
		async getFreshValue() {
			const [posts, totalPosts] = await Promise.all([
				prisma.post.findMany({
					where: { publishAt: { not: null, lte: now } },
					select: {
						id: true,
						title: true,
						slug: true,
						content: true,
						description: true,
						publishAt: true,
					},
					orderBy: { publishAt: 'desc' },
					take: top,
					skip,
				}),
				prisma.post.count({
					where: { publishAt: { not: null, lte: now } },
				}),
			])

			const postsWithMDX = await Promise.all(
				posts.map(async (post) => {
					const { code, frontmatter, previewUrls } = await compileMDX(
						post.content,
						{
							title: post.title,
						},
					)
					return {
						id: post.id,
						title: post.title,
						slug: post.slug,
						description: post.description,
						publishAt: post.publishAt?.toISOString() ?? null,
						code,
						frontmatter,
						previewUrls,
					}
				}),
			)

			return {
				posts: postsWithMDX,
				total: totalPosts,
			}
		},
	})
}

export async function warmFragmentsIndexPages({
	top,
	pageCount = DEFAULT_INDEX_WARM_PAGE_COUNT,
	locale = DEFAULT_PUBLICATION_LOCALE,
}: {
	top: number
	pageCount?: number
	locale?: string
}) {
	const limit = Math.max(1, pageCount)
	return Promise.all(
		Array.from({ length: limit }, (_, pageIndex) =>
			getCachedFragmentsIndex({
				top,
				skip: pageIndex * top,
				locale,
			}).catch((error) => {
				console.warn('fragments index prewarm error', {
					top,
					skip: pageIndex * top,
					error,
				})
				return null
			}),
		),
	)
}
