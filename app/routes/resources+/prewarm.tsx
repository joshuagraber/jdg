import { data } from 'react-router'
import { warmCardImage } from '#app/utils/card-image.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import {
	warmFragmentsIndexPages,
	warmPublishedFragment,
} from '#app/utils/fragments.server.ts'
import {
	FRAGMENTS_POSTS_PER_PAGE,
	getFragmentPreviewData,
} from '#app/utils/fragments.ts'
import { getHomeLinkUrls } from '#app/utils/home-links.server.ts'
import {
	DEFAULT_PUBLICATION_LOCALE,
	getPublicFragments,
	type PublicFragment,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'
import {
	getRecentFragments,
	recentFragmentCount,
} from '#app/utils/recent-fragments.server.ts'

async function warmRecentFragmentThumbnails(published?: PublicFragment[]) {
	const start = Date.now()
	const locale = DEFAULT_PUBLICATION_LOCALE
	let fragmentThumbnails = 0

	try {
		const posts =
			published?.slice(0, recentFragmentCount) ??
			(await getRecentFragments(locale))
		const results = await Promise.allSettled(
			posts.map(async (post) => {
				const { image } = getFragmentPreviewData(post, locale)
				return warmCardImage(image)
			}),
		)
		fragmentThumbnails = results.filter(
			(result) => result.status === 'fulfilled' && result.value,
		).length
	} catch (error) {
		console.warn('fragment thumbnail prewarm error', error)
	}

	return { fragmentThumbnails, fragmentThumbnailMs: Date.now() - start }
}

export async function loader({ request }: { request: Request }) {
	const auth = request.headers.get('authorization') || ''
	const expected = `Bearer ${process.env.INTERNAL_COMMAND_TOKEN}`
	if (!process.env.INTERNAL_COMMAND_TOKEN || auth !== expected) {
		return new Response('Forbidden', { status: 403 })
	}

	const reqUrl = new URL(request.url)
	const targetParam = reqUrl.searchParams.get('target') || 'fragments'
	const targets = new Set(targetParam.split(',').map((t) => t.trim()))

	const start = Date.now()
	let compiled = 0
	let total = 0
	let thumbnailStats = { fragmentThumbnails: 0, fragmentThumbnailMs: 0 }
	if (targets.has('fragments')) {
		// Share the publication snapshot so we only load revision bodies once.
		const published = isPublicationV2Enabled()
			? await getPublicFragments({ locale: DEFAULT_PUBLICATION_LOCALE })
			: undefined
		const thumbnailWarmup = warmRecentFragmentThumbnails(published)
		const posts = published
			? published.map(({ slug }) => ({ slug }))
			: await prisma.post.findMany({
					where: { publishAt: { not: null } },
					select: { id: true, slug: true },
					orderBy: { publishAt: 'desc' },
				})
		total = posts.length
		const concurrency = 2
		let index = 0

		const worker = async () => {
			// Use an index snapshot per iteration to keep types happy
			while (true) {
				const i = index++
				if (i >= posts.length) break
				const current = posts[i]!
				try {
					await warmPublishedFragment(current.slug)
					compiled++
				} catch (e) {
					// swallow; prewarm shouldn't fail the app
					console.warn('prewarm error', current.slug, e)
				}
			}
		}
		await Promise.all(
			Array.from({ length: Math.min(concurrency, posts.length) }, () =>
				worker(),
			),
		)
		await warmFragmentsIndexPages({ top: FRAGMENTS_POSTS_PER_PAGE })
		thumbnailStats = await thumbnailWarmup
	}

	// Also warm configured external link previews if requested.
	let previews = 0
	let previewsTotal = 0
	if (targets.has('link-previews')) {
		const links = await getHomeLinkUrls()
		previewsTotal = links.length
		const origin = reqUrl.origin
		const concurrency = 2
		let idx = 0
		const worker = async () => {
			while (true) {
				const i = idx++
				if (i >= links.length) break
				const link = links[i]!
				try {
					const res = await fetch(
						`${origin}/resources/link-preview?url=${encodeURIComponent(link)}`,
						{ headers: { Accept: 'application/json' } },
					)
					if (res.ok) {
						previews++
						const preview = await res.json()
						if (preview && typeof preview === 'object' && 'image' in preview)
							await warmCardImage(preview.image)
					}
				} catch {
					// ignore
				}
			}
		}
		await Promise.all(
			Array.from({ length: Math.min(concurrency, links.length) }, () =>
				worker(),
			),
		)
	}

	const ms = Date.now() - start
	return data({
		targets: Array.from(targets),
		compiled,
		total,
		previews,
		previewsTotal,
		...thumbnailStats,
		ms,
	})
}
