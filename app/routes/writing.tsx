import {
	data,
	type HeadersFunction,
	Link,
	type LoaderFunctionArgs,
	type MetaFunction,
	useLoaderData,
	useOutletContext,
} from 'react-router'
import { InternalLinkPreview } from '#app/components/link-preview-internal'
import { PublicationLink } from '#app/components/publication-link.tsx'
import { siteCopy } from '#app/content/site-copy'
import { getUiLocale, i18n } from '#app/i18n/index.ts'
import { Trans } from '#app/i18n/trans.tsx'
import { withCardImage } from '#app/utils/card-image.server.ts'
import { prisma } from '#app/utils/db.server'
import { lightweightPublicPages } from '#app/utils/env.server.ts'
import { getFragmentPreviewData } from '#app/utils/fragments.ts'
import {
	getHomeLinkPreviews,
	getHomeLinkUrls,
} from '#app/utils/home-links.server.ts'
import {
	getPublicFragments,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'
import { makeTimings, time } from '#app/utils/timing.server.ts'
import { Time } from './fragments+/__time'

export const meta: MetaFunction = () => [
	{ title: `${siteCopy.writing.title} | ${siteCopy.site.name}` },
]

export async function loader({ request }: LoaderFunctionArgs) {
	const timings = makeTimings('writing loader')
	const locale = getUiLocale()
	const recentFragments = await time(
		() => {
			if (isPublicationV2Enabled()) {
				return getPublicFragments({ locale }).then((posts) =>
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
			if (locale !== 'en') return Promise.resolve([])
			return prisma.post.findMany({
				where: {
					publishAt: {
						not: null,
						lte: new Date(),
					},
				},
				select: {
					title: true,
					slug: true,
					description: true,
					publishAt: true,
					previewTitle: true,
					previewDescription: true,
					previewImageId: true,
					previewImage: {
						select: { s3Key: true },
					},
				},
				orderBy: {
					publishAt: 'desc',
				},
				take: 4,
			})
		},
		{ timings, type: 'db:recent-fragments' },
	)

	const publicationUrls = await time(() => getHomeLinkUrls('writing'), {
		timings,
		type: 'db:home-link-urls',
	})
	return data(
		{
			fragments: recentFragments.map((post) => ({
				slug: post.slug,
				title: post.title,
				publishAt: post.publishAt,
				preview: withCardImage(getFragmentPreviewData(post, locale)),
			})),
			locale,
			publications: await getHomeLinkPreviews(
				publicationUrls,
				new URL(request.url).origin,
				lightweightPublicPages(),
			),
		},
		{ headers: { 'Server-Timing': timings.toString() } },
	)
}

export const headers: HeadersFunction = ({ loaderHeaders }) => {
	return {
		'Server-Timing': loaderHeaders.get('Server-Timing') ?? '',
	}
}

export default function WritingRoute() {
	const data = useLoaderData<typeof loader>()
	const standalone = useOutletContext() === 'writing'

	return (
		<main className="container max-w-4xl pb-24 pt-8 md:pt-16">
			<header className="max-w-3xl border-b border-border pb-12">
				<h1>{siteCopy.writing.title}</h1>
				<div className="mt-6 max-w-[65ch] space-y-5 text-body-md md:text-body-lg">
					<p>
						<Trans
							id="I’m trained as a fiction writer (M.F.A., <0>University of Pittsburgh</0>) and have published fiction, poetry, essays, and genre-bending work in journals and publications including Guernica, diagram, Glimmer Train, The New Guard Review’s BANG!, the Pittsburgh Post-Gazette, Adroit Journal, and Art Review."
							components={[
								<a
									key="pitt"
									href="https://www.writing.pitt.edu/graduate"
									rel="noreferrer noopener"
									target="_blank"
								/>,
							]}
						/>
					</p>
					<p>
						<Trans
							id="I also write and produce audio documentary, and I’m a founder of the storytelling collective <0>Cool Molecules Media</0>."
							components={[
								<a
									key="cool-molecules"
									href="https://coolmolecules.media/"
									rel="noreferrer noopener"
									target="_blank"
								/>,
							]}
						/>
					</p>
				</div>
			</header>
			<section
				aria-labelledby="publications-heading"
				className="border-b border-border py-12"
			>
				<h2 id="publications-heading" className="mb-6 text-2xl">
					{siteCopy.writing.publications}
				</h2>
				<ul className="grid gap-4 md:grid-cols-2">
					{data.publications.map((publication) => (
						<li key={publication.url}>
							<PublicationLink {...publication} standalone={standalone} />
						</li>
					))}
				</ul>
			</section>
			<section aria-labelledby="fragments-heading" className="py-12">
				<div className="flex items-baseline justify-between gap-6">
					<h2 id="fragments-heading" className="text-2xl">
						{siteCopy.writing.fragments}
					</h2>
					<Link
						className="shrink-0 underline underline-offset-4"
						to="/fragments"
					>
						{siteCopy.writing.viewFragments}
					</Link>
				</div>
				{data.fragments.length ? (
					<ul className="mt-6 grid gap-4 md:grid-cols-2">
						{data.fragments.map((fragment) => {
							const preview = fragment.preview
							const publishMeta = fragment.publishAt ? (
								<Time
									time={fragment.publishAt}
									locale={data.locale}
									standalone={standalone}
								/>
							) : null
							return (
								<li key={fragment.title + fragment.slug} lang={data.locale}>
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
				) : (
					<p className="mt-6 text-muted-foreground">
						{i18n._('No fragments have been published in this language yet.')}
					</p>
				)}
			</section>
		</main>
	)
}
