import { invariantResponse } from '@epic-web/invariant'
import {
	data,
	Link,
	useLoaderData,
	useOutletContext,
	type HeadersFunction,
} from 'react-router'
import { serverOnly$ } from 'vite-env-only/macros'
import { GeneralErrorBoundary } from '#app/components/error-boundary.tsx'
import {
	getFragmentMdxComponents,
	mdxComponents,
} from '#app/components/mdx/index.tsx'
import { useMDXComponent } from '#app/components/mdx/runtime.ts'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server'
import {
	getCachedFragmentBySlug,
	getCachedPublicFragmentBySlug,
} from '#app/utils/fragments.server.ts'
import { type LinkPreviewHandle } from '#app/utils/link-preview'
import { mergeMeta } from '#app/utils/merge-meta.ts'
import { toAbsoluteUrl } from '#app/utils/misc.tsx'
import {
	getPublicFragmentPath,
	getPublicFragmentSeoLinks,
} from '#app/utils/public-fragment-seo.ts'
import {
	getPublicFragmentAlternates,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'
import { type SEOHandle } from '#app/utils/seo.ts'
import { makeTimings, time } from '#app/utils/timing.server.ts'
import { type Route } from './+types/$slug'
import { getFragmentDocumentPreviews } from './__previews.server'
import { Time } from './__time'

export const handle: SEOHandle & LinkPreviewHandle = {
	getSitemapEntries: serverOnly$(async (_request) => {
		if (isPublicationV2Enabled()) return []

		const fragments = await prisma.post.findMany({
			where: { publishAt: { not: null, lte: new Date() } },
			select: { slug: true },
		})
		return fragments.map((post) => ({
			route: getPublicFragmentPath('en', post.slug),
			priority: 0.7,
		}))
	}),
	linkPreview: serverOnly$(async (context) => {
		const { resolveFragmentLinkPreview } = await import(
			'./$slug.preview.server.ts'
		)
		return resolveFragmentLinkPreview(context)
	}),
}

export async function loader({ params, request, context }: Route.LoaderArgs) {
	const timings = makeTimings('fragment slug loader')
	const url = new URL(request.url)
	if (isPublicationV2Enabled()) {
		const cached = await time(
			() => getCachedPublicFragmentBySlug({ slug: params.slug!, url }),
			{ timings, type: 'cache:fragment-slug' },
		)
		const alternates = await getPublicFragmentAlternates({
			releaseId: cached.post.releaseId,
		})

		return data(
			{
				post: cached.post,
				code: cached.code,
				previews: await getFragmentDocumentPreviews(
					cached.previewUrls,
					request,
					context,
				),
				ogURL: url,
				previewImageUrl: cached.previewImageUrl,
				alternates,
			},
			{
				headers: {
					'Server-Timing': timings.toString(),
					'Content-Language': 'en',
				},
			},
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
			previews: await getFragmentDocumentPreviews(
				cached.previewUrls,
				request,
				context,
			),
			ogURL: url,
			previewImageUrl: cached.previewImageUrl,
			alternates: [] as Array<{ locale: string; slug: string }>,
		},
		{
			headers: {
				'Server-Timing': timings.toString(),
				'Content-Language': 'en',
			},
		},
	)
}

export const headers: HeadersFunction = ({ loaderHeaders, errorHeaders }) => {
	const cacheControl = errorHeaders?.get('Cache-Control')
	return {
		'Server-Timing': loaderHeaders.get('Server-Timing') ?? '',
		...(loaderHeaders.get('Content-Language')
			? { 'Content-Language': loaderHeaders.get('Content-Language')! }
			: {}),
		...(cacheControl ? { 'Cache-Control': cacheControl } : {}),
	}
}

export const meta: Route.MetaFunction = ({ data, matches }) => {
	const parentMeta = matches[matches.length - 2]?.meta ?? []

	if (!data?.post) {
		return mergeMeta(parentMeta, [
			{ title: i18n._('Fragment Not Found | Joshua D. Graber') },
			{ description: i18n._('No fragment found') },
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
	const { post, code, alternates, previews } = useLoaderData<typeof loader>()
	const standalone = useOutletContext() === 'fragments'
	const components =
		import.meta.env.SSR && standalone
			? getFragmentMdxComponents(previews)
			: mdxComponents
	const Component = useMDXComponent(code)
	const otherLanguages = alternates?.filter(
		(alternate) => alternate.locale !== 'en',
	)

	return (
		<div className="jdg_typography mx-auto w-full max-w-screen-md p-8">
			<h1 className="mb-4" lang="en">
				{post.title}
			</h1>
			<p lang="en">{post.description}</p>
			<p className="text-sm text-neutral-500" lang="en">
				{post.publishAt ? (
					<Time time={post.publishAt} locale="en" standalone={standalone} />
				) : null}
			</p>
			{otherLanguages?.length ? (
				<nav
					aria-label={i18n._('Available translations')}
					className="mt-3 text-sm"
				>
					<span className="text-neutral-500">{i18n._('Also available:')} </span>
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
			<div lang="en">
				<Component components={components} />
			</div>
		</div>
	)
}

export const ErrorBoundary = GeneralErrorBoundary
