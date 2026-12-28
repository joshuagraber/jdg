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
import { prisma } from '#app/utils/db.server.ts'
import { getCachedPublicFragmentBySlug } from '#app/utils/fragments.server.ts'
import { type LinkPreviewHandle } from '#app/utils/link-preview'
import { mergeMeta } from '#app/utils/merge-meta.ts'
import { toAbsoluteUrl } from '#app/utils/misc.tsx'
import {
	getPublicFragmentPath,
	getPublicFragmentSeoLinks,
} from '#app/utils/public-fragment-seo.ts'
import {
	getPublicFragmentAlternates,
	getPublicFragmentSlugs,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'
import { type SEOHandle } from '#app/utils/seo.ts'
import { makeTimings, time } from '#app/utils/timing.server.ts'
import { type Route } from './+types/$locale.$slug'
import { getFragmentDocumentPreviews } from './__previews.server'
import { Time } from './__time'

export const handle: SEOHandle & LinkPreviewHandle = {
	getSitemapEntries: serverOnly$(async () => {
		if (!isPublicationV2Enabled()) return []
		const now = new Date()
		const languages = await prisma.language.findMany({
			where: { releaseEntries: { some: {} } },
			select: { locale: true },
		})
		const entries = await Promise.all(
			languages.map(async ({ locale }) => {
				const slugs = await getPublicFragmentSlugs({ locale, now })
				return slugs.map((slug) => ({
					route: getPublicFragmentPath(locale, slug),
					priority: 0.7 as const,
				}))
			}),
		)
		return entries.flat()
	}),
	linkPreview: serverOnly$(async (context) => {
		const { resolveFragmentLinkPreview } = await import(
			'./$slug.preview.server.ts'
		)
		return resolveFragmentLinkPreview(context)
	}),
}

export async function loader({ params, request, context }: Route.LoaderArgs) {
	invariantResponse(isPublicationV2Enabled(), 'Not found', { status: 404 })
	if (!params.locale || !params.slug) {
		throw new Response('Not found', { status: 404 })
	}
	const locale = params.locale.trim()
	const slug = params.slug.trim()
	const url = new URL(request.url)
	if (!locale || !slug) throw new Response('Not found', { status: 404 })
	if (locale === 'en') throw new Response('Not found', { status: 404 })

	const language = await prismaLanguage(locale)
	invariantResponse(language, 'Not found', { status: 404 })

	const timings = makeTimings('localized fragment loader')
	const cached = await time(
		() => getCachedPublicFragmentBySlug({ slug, locale, url }),
		{ timings, type: 'cache:localized-fragment-slug' },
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
			locale: language.locale,
			documentLocale: language.locale,
			direction: language.direction,
			alternates,
		},
		{
			headers: {
				'Server-Timing': timings.toString(),
				'Content-Language': language.locale,
			},
		},
	)
}

// Kept as a small indirection so the route's language lookup stays explicit and
// does not accidentally use a translation as a publication fallback.
async function prismaLanguage(locale: string) {
	return prisma.language.findUnique({
		where: { locale },
		select: { locale: true, direction: true },
	})
}

export const headers: HeadersFunction = ({ loaderHeaders, errorHeaders }) => {
	const cacheControl = errorHeaders?.get('Cache-Control')
	return {
		'Content-Language': loaderHeaders.get('Content-Language') ?? '',
		'Server-Timing': loaderHeaders.get('Server-Timing') ?? '',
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

	const imageUrl = data.previewImageUrl
	const absoluteImageUrl = toAbsoluteUrl(imageUrl, data.ogURL)
	const previewTitle = data.post.previewTitle?.trim() || data.post.title
	const previewDescription =
		data.post.previewDescription?.trim() ||
		`Fragment: ${data.post.title}${data.post.description ? ', ' + data.post.description : ''}`
	const meta = mergeMeta(parentMeta, [
		{ title: `${data.post.title} | Joshua D. Graber` },
		{
			name: 'description',
			property: 'description',
			content: `Fragment: ${data.post.title}${data.post.description ? ', ' + data.post.description : ''}`,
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
		{ property: 'og:url', name: 'og:url', content: data.ogURL.toString() },
		{ property: 'og:locale', name: 'og:locale', content: data.locale },
		...(absoluteImageUrl
			? [
					{ property: 'og:image', name: 'og:image', content: absoluteImageUrl },
					{
						property: 'og:image:alt',
						name: 'og:image:alt',
						content: data.post.title,
					},
					{ name: 'twitter:card', content: 'summary_large_image' },
					{ name: 'twitter:image', content: absoluteImageUrl },
				]
			: []),
	])
	return [
		...meta,
		...getPublicFragmentSeoLinks({
			url: data.ogURL,
			alternates: data.alternates,
		}),
	]
}

export default function LocalizedFragment() {
	const { post, code, alternates, locale, direction, previews } =
		useLoaderData<typeof loader>()
	const standalone = useOutletContext() === 'fragments'
	const components =
		import.meta.env.SSR && standalone
			? getFragmentMdxComponents(previews)
			: mdxComponents
	const Component = useMDXComponent(code)
	const otherLanguages = alternates.filter(
		(alternate) => alternate.locale !== locale,
	)

	return (
		<div className="jdg_typography mx-auto w-full max-w-screen-md p-8">
			<h1
				className="mb-4"
				lang={locale}
				dir={direction === 'rtl' ? 'rtl' : 'ltr'}
			>
				{post.title}
			</h1>
			{post.description ? (
				<p lang={locale} dir={direction === 'rtl' ? 'rtl' : 'ltr'}>
					{post.description}
				</p>
			) : null}
			<p
				className="text-sm text-neutral-500"
				lang={locale}
				dir={direction === 'rtl' ? 'rtl' : 'ltr'}
			>
				{post.publishAt ? (
					<Time time={post.publishAt} locale={locale} standalone={standalone} />
				) : null}
			</p>
			{otherLanguages.length ? (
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
			<div lang={locale} dir={direction === 'rtl' ? 'rtl' : 'ltr'}>
				<Component components={components} />
			</div>
		</div>
	)
}

export const ErrorBoundary = GeneralErrorBoundary
