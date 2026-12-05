import {
	data,
	type HeadersFunction,
	Link,
	type MetaFunction,
	useLoaderData,
} from 'react-router'
import { LinkPreview } from '#app/components/link-preview'
import { InternalLinkPreview } from '#app/components/link-preview-internal'
import { siteCopy } from '#app/content/site-copy'
import { prisma } from '#app/utils/db.server'
import { getFragmentPreviewData } from '#app/utils/fragments.ts'
import { getHomeLinkUrls } from '#app/utils/home-links.server.ts'
import { makeTimings, time } from '#app/utils/timing.server.ts'
import {
	getPublicFragments,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'
import { Time } from './fragments+/__time'

export const meta: MetaFunction = () => [
	{ title: `${siteCopy.writing.title} | ${siteCopy.site.name}` },
]

export async function loader() {
	const timings = makeTimings('writing loader')
	const recentFragments = await time(
		() => {
			if (isPublicationV2Enabled()) {
				return getPublicFragments().then((posts) =>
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
			fragments: recentFragments,
			publicationUrls,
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

	return (
		<main className="container max-w-4xl pb-24 pt-8 md:pt-16">
			<header className="max-w-3xl border-b border-border pb-12">
				<h1>{siteCopy.writing.title}</h1>
				<div className="mt-6 max-w-[65ch] space-y-5 text-body-md md:text-body-lg">
					<p>
						{siteCopy.writing.introBeforeUniversity}
						<a
							href="https://www.writing.pitt.edu/graduate"
							rel="noreferrer noopener"
							target="_blank"
						>
							University of Pittsburgh
						</a>
						{siteCopy.writing.introAfterUniversity}
					</p>
					<p>
						{siteCopy.writing.audioBeforeCoolMolecules}
						<a
							href="https://coolmolecules.media/"
							rel="noreferrer noopener"
							target="_blank"
						>
							Cool Molecules Media
						</a>
						{siteCopy.writing.audioAfterCoolMolecules}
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
					{data.publicationUrls.map((url) => (
						<li key={url}>
							<LinkPreview url={url} className="w-full" />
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
				<ul className="mt-6 grid gap-4 md:grid-cols-2">
					{data.fragments.map((fragment) => {
						const path = `/fragments/${fragment.slug}`
						const preview = getFragmentPreviewData(fragment)
						const publishMeta = fragment.publishAt ? (
							<Time time={fragment.publishAt} />
						) : null
						return (
							<li key={fragment.title + fragment.slug}>
								<InternalLinkPreview
									to={path}
									data={preview}
									className="w-full"
									meta={publishMeta}
								/>
							</li>
						)
					})}
				</ul>
			</section>
		</main>
	)
}
