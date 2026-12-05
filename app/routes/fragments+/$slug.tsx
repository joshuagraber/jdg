import { invariantResponse } from '@epic-web/invariant'
import { data, Link, useLoaderData, type HeadersFunction } from 'react-router'
import { serverOnly$ } from 'vite-env-only/macros'
import { GeneralErrorBoundary } from '#app/components/error-boundary.tsx'
import { mdxComponents } from '#app/components/mdx/index.tsx'
import { useMDXComponent } from '#app/components/mdx/runtime.ts'
import { prisma } from '#app/utils/db.server'
import { getCachedFragmentBySlug } from '#app/utils/fragments.server.ts'
import { type LinkPreviewHandle } from '#app/utils/link-preview'
import { mergeMeta } from '#app/utils/merge-meta.ts'
import { toAbsoluteUrl } from '#app/utils/misc.tsx'
import {
	getPublicFragmentAlternates,
	getPublicFragmentSlugs,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'
import { getPublicFragmentSeoLinks } from '#app/utils/public-fragment-seo.ts'
import { getPublicFragmentPath } from '#app/utils/public-fragment-seo.ts'
import { type SEOHandle } from '#app/utils/seo.ts'
import { makeTimings, time } from '#app/utils/timing.server.ts'
import { type Route } from './+types/$slug'
import { Time } from './__time'

export const handle: SEOHandle & LinkPreviewHandle = {
	getSitemapEntries: serverOnly$(async (_request) => {
		if (isPublicationV2Enabled()) {
			const slugs = await getPublicFragmentSlugs()
			return slugs.map((slug) => ({
				route: `/fragments/${slug}`,
				priority: 0.7,
			}))
		}

		const fragments = await prisma.post.findMany({
			where: { publishAt: { not: null, lte: new Date() } },
			select: { slug: true },
		})
		return fragments.map((post) => {
			return { route: `/fragments/${post.slug}`, priority: 0.7 }
		})
	}),
	linkPreview: serverOnly$(async (context) => {
		const { resolveFragmentLinkPreview } = await import(
			'./$slug.preview.server.ts'
		)
		return resolveFragmentLinkPreview(context)
	}),
}

export async function loader({ params, request }: Route.LoaderArgs) {
	const timings = makeTimings('fragment slug loader')
	const url = new URL(request.url)
	if (isPublicationV2Enabled()) {
		const cached = await time(
			() => getCachedFragmentBySlug({ slug: params.slug! }),
			{ timings, type: 'cache:fragment-slug' },
		)
		const releaseId =
			'releaseId' in cached.post ? cached.post.releaseId : undefined
		const alternates = releaseId
			? await getPublicFragmentAlternates({ releaseId })
			: []

		return data(
			{
				post: cached.post,
				code: cached.code,
				ogURL: url,
				previewImageUrl: cached.previewImageUrl,
				alternates,
			},
			{ headers: { 'Server-Timing': timings.toString() } },
		)
	}

	const version = await time(
		() =>
			prisma.post.findUnique({
				where: {
					slug: params.slug,
					publishAt: { not: null, lte: new Date() },
				},
				select: {
					id: true,
					publishAt: true,
					updatedAt: true,
				},
			}),
		{ timings, type: 'db:fragment-version' },
	)

	invariantResponse(version?.publishAt, 'Not found', { status: 404 })

	const cached = await time(
		() =>
			getCachedFragmentBySlug({
				slug: params.slug!,
				updatedAt: version.updatedAt,
			}),
		{ timings, type: 'cache:fragment-slug' },
	)

	return data(
		{
			post: cached.post,
			code: cached.code,
			ogURL: url,
			previewImageUrl: cached.previewImageUrl,
			alternates: [] as Array<{ locale: string; slug: string }>,
		},
		{ headers: { 'Server-Timing': timings.toString() } },
	)
}

export const headers: HeadersFunction = ({ loaderHeaders }) => {
	return {
		'Server-Timing': loaderHeaders.get('Server-Timing') ?? '',
	}
}

export const meta: Route.MetaFunction = ({ data, matches }) => {
	const parentMeta = matches[matches.length - 2]?.meta ?? []

	if (!data?.post) {
		return mergeMeta(parentMeta, [
			{ title: 'Fragment Not Found | Joshua D. Graber' },
			{ description: 'No fragment found' },
		])
	}

	const { post } = data
	const imageUrl = data.previewImageUrl
	const absoluteImageUrl = toAbsoluteUrl(imageUrl, data.ogURL)
	const previewTitle = post.previewTitle?.trim() || post.title
	const previewDescription =
		post.previewDescription?.trim() ||
		`Fragment: ${post.title}${post.description ? ', ' + post.description : ''}`

	const meta = mergeMeta(parentMeta, [
		{ title: `${post.title} | Joshua D. Graber` },
		{
			name: 'description',
			property: 'description',
			content: `Fragment: ${post.title}${post.description ? ', ' + post.description : ''}`,
		},
		{
			property: 'og:title',
			name: 'og:title',
			content: previewTitle,
		},
		{
			property: 'og:description',
			name: 'og:description',
			content: previewDescription,
		},
		{ name: 'twitter:title', content: previewTitle },
		{ name: 'twitter:description', content: previewDescription },
		{ property: 'og:type', name: 'og:type', content: 'article' },
		{
			property: 'og:url',
			name: 'og:url',
			content: data?.ogURL.toString(),
		},
		...(absoluteImageUrl
			? [
					{ property: 'og:image', name: 'og:image', content: absoluteImageUrl },
					{
						property: 'og:image:alt',
						name: 'og:image:alt',
						content: post.title,
					},
					{ name: 'twitter:card', content: 'summary_large_image' },
					{ name: 'twitter:image', content: absoluteImageUrl },
				]
			: []),
	])
	if (!data.alternates) return meta
	return [
		...meta,
		...getPublicFragmentSeoLinks({
			url: data.ogURL,
			alternates: data.alternates,
		}),
	]
}

export default function Fragment() {
	const { post, code, alternates } = useLoaderData<typeof loader>()
	const Component = useMDXComponent(code)
	const otherLanguages = alternates?.filter(
		(alternate) => alternate.locale !== 'en',
	)

	return (
		<div className="jdg_typography mx-auto w-full max-w-screen-md p-8">
			<h1 className="mb-4">{post.title}</h1>
			<p>{post.description}</p>
			<p className="text-sm text-neutral-500">
				{post.publishAt ? <Time time={post.publishAt} /> : null}
			</p>
			{otherLanguages?.length ? (
				<nav aria-label="Available translations" className="mt-3 text-sm">
					<span className="text-neutral-500">Also available: </span>
					{otherLanguages.map((alternate) => (
						<Link
							key={alternate.locale}
							className="mr-3 underline underline-offset-4"
							to={getPublicFragmentPath(alternate.locale, alternate.slug)}
						>
							{alternate.locale}
						</Link>
					))}
				</nav>
			) : null}
			<div>
				<Component components={mdxComponents} />
			</div>
		</div>
	)
}

export const ErrorBoundary = GeneralErrorBoundary
