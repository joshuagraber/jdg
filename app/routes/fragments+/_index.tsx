import { useEffect, useRef } from 'react'
import {
	data,
	Link,
	redirect,
	useLoaderData,
	useLocation,
	type HeadersFunction,
} from 'react-router'
import { GeneralErrorBoundary } from '#app/components/error-boundary.tsx'
import { mdxComponents } from '#app/components/mdx/index.tsx'
import { useMDXComponent } from '#app/components/mdx/runtime.ts'
import { siteCopy } from '#app/content/site-copy.ts'
import { i18n } from '#app/i18n/index.ts'
import { getCachedFragmentsIndex } from '#app/utils/fragments.server.ts'
import { FRAGMENTS_POSTS_PER_PAGE } from '#app/utils/fragments.ts'
import { type LinkPreviewHandle } from '#app/utils/link-preview'
import { mergeMeta } from '#app/utils/merge-meta.ts'
import { getPublicFragmentPath } from '#app/utils/public-fragment-seo.ts'
import {
	getAvailablePublicLanguages,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'
import { normalizeLocale } from '#app/utils/publication.server.ts'
import { makeTimings, time } from '#app/utils/timing.server.ts'
import { type Route } from './+types/_index'
import { PaginationBar } from './__pagination-bar'
import { Time } from './__time'

export const POSTS_PER_PAGE = FRAGMENTS_POSTS_PER_PAGE
const fragmentsDescription = () =>
	i18n._('Fragments and short posts by Joshua D. Graber')
const MAX_POSTS_PER_PAGE = 50
const MAX_PAGINATION_SKIP = 1_000_000

function parsePaginationParam(
	value: string | null,
	fallback: number,
	minimum: number,
	maximum: number,
) {
	if (!value) return fallback
	const parsed = Number(value)
	if (!Number.isFinite(parsed)) return fallback
	return Math.min(maximum, Math.max(minimum, Math.trunc(parsed)))
}

export const handle: LinkPreviewHandle = {
	async linkPreview({ request }) {
		const url = new URL(request.url)
		return {
			url: '/fragments',
			title: i18n._('Fragments | Joshua D. Graber'),
			description: fragmentsDescription(),
			domain: url.hostname,
		}
	},
}

export async function loader({ request }: Route.LoaderArgs) {
	const timings = makeTimings('fragments index loader')
	const url = new URL(request.url ?? 'https://www.joshuadgraber.com')
	const rawLocale = url.searchParams.get('lang')
	const locale = rawLocale ? normalizeLocale(rawLocale) : 'en'
	if (!locale) throw new Response('Not found', { status: 404 })
	const publicationV2 = isPublicationV2Enabled()
	const languages = publicationV2 ? await getAvailablePublicLanguages() : []
	if (
		(!publicationV2 && locale !== 'en') ||
		(publicationV2 &&
			locale !== 'en' &&
			!languages.some((language) => language.locale === locale))
	) {
		throw new Response('Not found', { status: 404 })
	}
	const top = parsePaginationParam(
		url.searchParams.get('top'),
		POSTS_PER_PAGE,
		1,
		MAX_POSTS_PER_PAGE,
	)
	const skip = parsePaginationParam(
		url.searchParams.get('skip'),
		0,
		0,
		MAX_PAGINATION_SKIP,
	)
	const rawTop = url.searchParams.get('top')
	const rawSkip = url.searchParams.get('skip')
	if (
		(rawTop !== null && rawTop !== String(top)) ||
		(rawSkip !== null && rawSkip !== String(skip))
	) {
		const normalizedUrl = new URL(url)
		normalizedUrl.searchParams.set('top', String(top))
		normalizedUrl.searchParams.set('skip', String(skip))
		return redirect(normalizedUrl.toString())
	}
	const cached = await time(
		() => getCachedFragmentsIndex({ top, skip, locale }),
		{
			timings,
			type: 'cache:fragments-index',
		},
	)

	return data(
		{
			posts: cached.posts,
			total: cached.total,
			top,
			skip,
			locale,
			documentLocale: locale,
			direction:
				languages.find((language) => language.locale === locale)?.direction ??
				'ltr',
			languages,
			ogURL: url,
		},
		{
			headers: {
				'Server-Timing': timings.toString(),
				'Content-Language': locale,
			},
		},
	)
}

export const headers: HeadersFunction = ({ loaderHeaders }) => {
	return {
		'Server-Timing': loaderHeaders.get('Server-Timing') ?? '',
		'Content-Language': loaderHeaders.get('Content-Language') ?? 'en',
	}
}

export const meta: Route.MetaFunction = ({ data, matches }) => {
	const parentMeta = matches[matches.length - 2]?.meta ?? []

	const metadata = mergeMeta(parentMeta, [
		{ title: i18n._('Fragments | Joshua D. Graber') },
		{
			name: 'description',
			property: 'description',
			content: fragmentsDescription(),
		},
		{
			name: 'og:description',
			property: 'og:description',
			content: fragmentsDescription(),
		},
		{
			property: 'og:title',
			name: 'og:title',
			content: i18n._('Fragments | Joshua D. Graber'),
		},
		{ property: 'og:url', content: data?.ogURL.toString() },
	])
	if (!data?.ogURL) return metadata
	const canonical = new URL(data.ogURL)
	if (data.locale === 'en') canonical.searchParams.delete('lang')
	else canonical.searchParams.set('lang', data.locale)
	return [
		...metadata,
		{ tagName: 'link', rel: 'canonical', href: canonical.toString() },
		...data.languages.map((language) => {
			const alternate = new URL(canonical)
			if (language.locale === 'en') alternate.searchParams.delete('lang')
			else alternate.searchParams.set('lang', language.locale)
			return {
				tagName: 'link',
				rel: 'alternate',
				hrefLang: language.locale,
				href: alternate.toString(),
			}
		}),
	]
}

function PostContent({ code }: { code: string }) {
	const Component = useMDXComponent(code)
	return <Component components={mdxComponents} />
}

export default function Fragments() {
	const { posts, total, top, skip, locale, languages } =
		useLoaderData<typeof loader>()
	const location = useLocation()
	const isFirstRender = useRef(true)

	// Ensure we scroll to the top whenever pagination (query) changes
	useEffect(() => {
		if (isFirstRender.current) {
			isFirstRender.current = false
			return
		}
		window.scrollTo({ top: 0, behavior: 'auto' })
	}, [location.search])

	return (
		<main className="container max-w-3xl pb-24 pt-10 md:pt-16">
			<header className="mb-12 border-b border-border pb-10">
				<h1 className="font-serif text-4xl font-normal tracking-tight md:text-5xl">
					{siteCopy.fragments.title}
				</h1>
				<p className="mt-4 max-w-prose font-serif text-lg text-muted-foreground md:text-xl">
					{siteCopy.fragments.intro}
				</p>
				{languages.length > 1 ? (
					<nav
						aria-label={i18n._('Fragment languages')}
						className="mt-5 text-sm"
					>
						<span className="mr-2 text-muted-foreground">
							{i18n._('Language:')}
						</span>
						{languages.map((language) => {
							const languageSearch =
								language.locale === 'en'
									? ''
									: `?lang=${encodeURIComponent(language.locale)}`
							return language.locale === locale ? (
								<span
									key={language.locale}
									aria-current="page"
									className="mr-3 font-medium"
								>
									{language.label}
								</span>
							) : (
								<Link
									key={language.locale}
									to={{ search: languageSearch }}
									className="mr-3 underline underline-offset-4"
								>
									{language.label}
								</Link>
							)
						})}
					</nav>
				) : null}
			</header>

			<div className="divide-y divide-border">
				{posts.map((post) => (
					<article key={post.id} className="py-10 first:pt-0 last:pb-0">
						<Link
							to={getPublicFragmentPath(locale, post.slug)}
							className="group block no-underline focus:outline-none"
						>
							<h2 className="font-serif text-2xl font-normal tracking-tight text-foreground underline decoration-transparent underline-offset-4 transition group-hover:decoration-current group-focus-visible:decoration-current md:text-3xl">
								{post.title}
							</h2>
							{post.description ? (
								<p className="mt-2 font-serif text-base text-muted-foreground md:text-lg">
									{post.description}
								</p>
							) : null}
							{post.publishAt ? (
								<p className="mt-3 text-sm text-muted-foreground">
									<Time
										time={post.publishAt}
										locale={locale === 'en' ? undefined : locale}
									/>
								</p>
							) : null}
						</Link>
						<div className="jdg_typography mt-7 max-w-none font-serif text-base leading-relaxed md:text-lg">
							<PostContent code={post.code} />
						</div>
					</article>
				))}
			</div>

			<div className="mt-12 border-t border-border pt-8">
				<PaginationBar total={total} top={top} skip={skip} />
			</div>
		</main>
	)
}

export const ErrorBoundary = GeneralErrorBoundary
