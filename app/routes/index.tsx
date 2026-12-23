import {
	data,
	Link,
	useLoaderData,
	useOutletContext,
	type HeadersFunction,
	type LoaderFunctionArgs,
} from 'react-router'
import { InternalLinkPreview } from '#app/components/link-preview-internal'
import { PublicationLink } from '#app/components/publication-link.tsx'
import { HOME_EXPERIMENT_PREVIEWS } from '#app/content/experiments'
import { siteCopy } from '#app/content/site-copy'
import { getUiLocale, i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server'
import {
	getFragmentPreviewData,
	matchLocalFragmentPreview,
} from '#app/utils/fragments.ts'
import {
	getHomeLinkPreviews,
	getHomeLinkUrls,
} from '#app/utils/home-links.server.ts'
import {
	getPublicFragments,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'
import { makeTimings, time } from '#app/utils/timing.server.ts'
import { resolveFragmentLinkPreview } from './fragments+/$slug.preview.server.ts'
import { Time } from './fragments+/__time'

export async function loader({ request }: LoaderFunctionArgs) {
	const timings = makeTimings('index loader')
	const fragmentLocale = getUiLocale()
	const fragments = await time(
		() => {
			if (isPublicationV2Enabled()) {
				return getPublicFragments({ locale: fragmentLocale }).then((posts) =>
					posts.slice(0, 4).map((post) => ({
						title: post.title,
						slug: post.slug,
						description: post.description,
						publishAt: post.publishAt as Date | null,
						previewTitle: post.previewTitle,
						previewDescription: post.previewDescription,
						previewImageId: post.previewImageId,
						previewImage: post.previewImage,
					})),
				)
			}
			if (fragmentLocale !== 'en') return []
			return prisma.post.findMany({
				where: { publishAt: { not: null, lte: new Date() } },
				select: {
					title: true,
					slug: true,
					description: true,
					publishAt: true,
					previewTitle: true,
					previewDescription: true,
					previewImageId: true,
					previewImage: { select: { s3Key: true } },
				},
				orderBy: { publishAt: 'desc' },
				take: 4,
			})
		},
		{ timings, type: 'db:recent-fragments' },
	)
	const publicationUrls = await time(() => getHomeLinkUrls('writing'), {
		timings,
		type: 'db:home-link-urls',
	})
	const siteUrl = new URL(request.url)
	const experimentPreviews = HOME_EXPERIMENT_PREVIEWS.map((preview) => ({
		to: preview.to,
		animation: preview.animation,
		data: {
			url: preview.url,
			title: preview.title,
			description: preview.description,
			imageLight: preview.images?.light ?? null,
			imageDark: preview.images?.dark ?? null,
			imageAlt: preview.imageAlt,
			domain: siteUrl.hostname,
		},
	}))
	return data(
		{
			fragments,
			fragmentLocale,
			publications: getHomeLinkPreviews(
				publicationUrls.slice(0, 4),
				siteUrl.origin,
			).map((card) => {
				if (!import.meta.env.WHEEL_MONITOR || card.domain) return card
				// Local fragments must respect the current publication state.
				const fragment = matchLocalFragmentPreview(card.url, siteUrl.origin)
				if (!fragment) return card
				return {
					url: card.url,
					domain: fragment.url.hostname,
					preview: resolveFragmentLinkPreview(fragment).then(
						(data) =>
							data && {
								title: data.title ?? undefined,
								description: data.description ?? undefined,
								image: data.image ?? undefined,
							},
					),
				}
			}),
			experimentPreviews,
		},
		{ headers: { 'Server-Timing': timings.toString() } },
	)
}

export const headers: HeadersFunction = ({ loaderHeaders }) => ({
	'Server-Timing': loaderHeaders.get('Server-Timing') ?? '',
})

export default function Index() {
	const data = useLoaderData<typeof loader>()
	const standalone = useOutletContext() === 'home'
	return (
		<main className="container max-w-3xl pb-24 pt-8 md:pt-16">
			<header className="mb-16 border-b border-border pb-12">
				<h1 className="mb-6 text-4xl md:text-6xl">{siteCopy.home.greeting}</h1>
				<p className="max-w-[65ch] text-body-lg md:text-body-xl">
					{siteCopy.home.intro}
				</p>
				<p className="mt-8 max-w-[65ch] italic text-muted-foreground">
					{siteCopy.home.aside}
				</p>
			</header>
			<section
				aria-labelledby="writing-heading"
				className="border-b border-border pb-12"
			>
				<p className="mb-4 font-sans text-xs uppercase tracking-widest text-muted-foreground">
					{siteCopy.home.writingLabel}
				</p>
				<h2 id="writing-heading" className="mb-4">
					{siteCopy.home.writingHeading}
				</h2>
				<p>{siteCopy.home.writingDescription}</p>
				<div className="mt-8">
					<p className="mb-3 font-sans text-sm text-muted-foreground">
						{siteCopy.home.publicationHeading}
					</p>
					<ul className="grid gap-4">
						{data.publications.map((publication) => (
							<li key={publication.url}>
								<PublicationLink {...publication} standalone={standalone} />
							</li>
						))}
					</ul>
				</div>
				<Link
					className="mt-8 inline-block underline underline-offset-4"
					to="/writing"
				>
					{siteCopy.home.exploreWriting}
				</Link>
			</section>
			<section
				aria-labelledby="fragments-heading"
				className="border-b border-border py-12"
			>
				<p className="mb-4 font-sans text-xs uppercase tracking-widest text-muted-foreground">
					{siteCopy.home.fragmentsLabel}
				</p>
				<h2 id="fragments-heading" className="mb-6">
					{siteCopy.home.fragmentsHeading}
				</h2>
				<ul className="mt-8 grid gap-4">
					{data.fragments.slice(0, 2).map((fragment) => {
						const preview = getFragmentPreviewData(
							fragment,
							data.fragmentLocale,
						)
						const publishMeta = fragment.publishAt ? (
							<Time
								time={fragment.publishAt}
								locale={data.fragmentLocale}
								standalone={standalone}
							/>
						) : null

						return (
							<li
								key={fragment.title + fragment.slug}
								lang={data.fragmentLocale}
							>
								<InternalLinkPreview
									to={preview.url}
									data={preview}
									className="w-full"
									meta={publishMeta}
								/>
							</li>
						)
					})}
				</ul>
				{data.fragments.length === 0 ? (
					<p className="mt-8 text-muted-foreground">
						{i18n._('No fragments have been published in this language yet.')}
					</p>
				) : null}
				<Link
					className="mt-8 inline-block underline underline-offset-4"
					to="/fragments"
				>
					{siteCopy.home.allFragments}
				</Link>
			</section>
			<section
				aria-labelledby="experiments-heading"
				className="border-b border-border py-12"
			>
				<p className="mb-4 font-sans text-xs uppercase tracking-widest text-muted-foreground">
					{siteCopy.home.experimentsLabel}
				</p>
				<h2 id="experiments-heading" className="mb-4">
					{siteCopy.home.experimentsHeading}
				</h2>
				<p>{siteCopy.home.experimentsDescription}</p>
				<ul className="mt-8 grid gap-4">
					{data.experimentPreviews.map((preview) => (
						<li key={preview.to}>
							<InternalLinkPreview
								to={preview.to}
								data={preview.data}
								animation={preview.animation}
								className="w-full"
							/>
						</li>
					))}
				</ul>
			</section>
			<section aria-labelledby="work-heading" className="py-12">
				<p className="mb-4 font-sans text-xs uppercase tracking-widest text-muted-foreground">
					{siteCopy.home.workLabel}
				</p>
				<h2 id="work-heading" className="mb-4">
					{siteCopy.home.workHeading}
				</h2>
				<p>{siteCopy.home.workDescription}</p>
				<nav
					aria-label={siteCopy.home.otherWork}
					className="mt-8 flex flex-wrap gap-x-6 gap-y-3"
				>
					<Link className="underline underline-offset-4" to="/editing">
						{siteCopy.nav.editing}
					</Link>
					<Link className="underline underline-offset-4" to="/software">
						{siteCopy.nav.software}
					</Link>
					<Link className="underline underline-offset-4" to="/contact">
						{siteCopy.home.sayHello}
					</Link>
				</nav>
			</section>
		</main>
	)
}
