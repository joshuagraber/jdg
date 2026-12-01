import { invariantResponse } from '@epic-web/invariant'
import { data, useLoaderData, type HeadersFunction } from 'react-router'
import { serverOnly$ } from 'vite-env-only/macros'
import { GeneralErrorBoundary } from '#app/components/error-boundary.tsx'
import { mdxComponents } from '#app/components/mdx/index.tsx'
import { useMDXComponent } from '#app/components/mdx/runtime.ts'
import { prisma } from '#app/utils/db.server'
import { getCachedFragmentBySlug } from '#app/utils/fragments.server.ts'
import { type LinkPreviewHandle } from '#app/utils/link-preview'
import { mergeMeta } from '#app/utils/merge-meta.ts'
import { toAbsoluteUrl } from '#app/utils/misc.tsx'
import { type SEOHandle } from '#app/utils/seo.ts'
import { makeTimings, time } from '#app/utils/timing.server.ts'
import { type Route } from './+types/$slug'
import { Time } from './__time'

export const handle: SEOHandle & LinkPreviewHandle = {
	getSitemapEntries: serverOnly$(async (_request) => {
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

	return mergeMeta(parentMeta, [
		{ title: `${post.title} | Joshua D. Graber` },
		{
			name: 'description',
			property: 'description',
			content: `Fragment: ${post.title}${post.description ? ', ' + post.description : ''}`,
		},
		{ property: 'og:title', name: 'og:title', content: post.title },
		{
			property: 'og:description',
			name: 'og:description',
			content: `Fragment: ${post.title}${post.description ? ', ' + post.description : ''}`,
		},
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
}

export default function Fragment() {
	const { post, code } = useLoaderData<typeof loader>()
	const Component = useMDXComponent(code)

	return (
		<div className="jdg_typography mx-auto w-full max-w-screen-md p-8">
			<h1 className="mb-4">{post.title}</h1>
			<p>{post.description}</p>
			<p className="text-sm text-neutral-500">
				{post.publishAt ? <Time time={post.publishAt} /> : null}
			</p>
			<div>
				<Component components={mdxComponents} />
			</div>
		</div>
	)
}

export const ErrorBoundary = GeneralErrorBoundary
