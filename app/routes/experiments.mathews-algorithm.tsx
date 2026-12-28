import { ClientOnly } from 'remix-utils/client-only'
import '@joshuagraber/digital-poetics/styles'
import '#app/styles/digital-poetics.css'
import { Button } from '#app/components/ui/button.tsx'
import { MATHEWS_ALGORITHM_LINK_PREVIEW } from '#app/content/experiments'
import MathewsApp from '#app/digital-poetics/MathewsApp.tsx'
import { i18n } from '#app/i18n/index.ts'
import { Trans } from '#app/i18n/trans.tsx'
import { getHints } from '#app/utils/client-hints.tsx'
import { type LinkPreviewHandle } from '#app/utils/link-preview'
import { type Route } from './+types'

const PDF_PATH = '/pdf/mathews_algorithm.pdf'

function resolveMathewsImage(theme?: string | null) {
	return theme === 'dark'
		? MATHEWS_ALGORITHM_LINK_PREVIEW.images.dark
		: MATHEWS_ALGORITHM_LINK_PREVIEW.images.light
}

const getMathewsLinkPreviewContent = () =>
	JSON.stringify({
		url: MATHEWS_ALGORITHM_LINK_PREVIEW.url,
		title: MATHEWS_ALGORITHM_LINK_PREVIEW.title,
		description: MATHEWS_ALGORITHM_LINK_PREVIEW.description,
		image: MATHEWS_ALGORITHM_LINK_PREVIEW.images.light,
		imageLight: MATHEWS_ALGORITHM_LINK_PREVIEW.images.light,
		imageDark: MATHEWS_ALGORITHM_LINK_PREVIEW.images.dark,
		imageAlt: MATHEWS_ALGORITHM_LINK_PREVIEW.imageAlt,
	})

export const handle: LinkPreviewHandle = {
	async linkPreview({ request }) {
		const hints = getHints(request)
		const hostname = new URL(request.url).hostname
		const image = resolveMathewsImage(hints.theme)
		return {
			url: MATHEWS_ALGORITHM_LINK_PREVIEW.url,
			title: MATHEWS_ALGORITHM_LINK_PREVIEW.title,
			description: MATHEWS_ALGORITHM_LINK_PREVIEW.description,
			image,
			imageLight: MATHEWS_ALGORITHM_LINK_PREVIEW.images.light,
			imageDark: MATHEWS_ALGORITHM_LINK_PREVIEW.images.dark,
			imageAlt: MATHEWS_ALGORITHM_LINK_PREVIEW.imageAlt,
			domain: hostname,
		}
	},
}

export const meta: Route.MetaFunction = ({ matches }) => {
	const rootMatch = matches.find((match) => match?.id === 'root')
	const rootData = rootMatch?.data as
		| {
				requestInfo?: {
					hints?: { theme?: string | null }
					ogURL?: URL | string
				}
		  }
		| undefined
	const theme = rootData?.requestInfo?.hints?.theme ?? null
	const ogURL = rootData?.requestInfo?.ogURL
	const previewImage = resolveMathewsImage(theme)
	const absolutePreviewImage =
		typeof ogURL === 'string' || ogURL instanceof URL
			? new URL(previewImage, ogURL).toString()
			: previewImage
	const title = `${MATHEWS_ALGORITHM_LINK_PREVIEW.title} | JDG`

	return [
		{ title },
		{
			name: 'description',
			property: 'description',
			content: MATHEWS_ALGORITHM_LINK_PREVIEW.description,
		},
		{ property: 'og:title', name: 'og:title', content: title },
		{
			property: 'og:description',
			name: 'og:description',
			content: MATHEWS_ALGORITHM_LINK_PREVIEW.description,
		},
		{ property: 'og:type', name: 'og:type', content: 'article' },
		{ property: 'og:image', name: 'og:image', content: absolutePreviewImage },
		{
			property: 'og:image:alt',
			name: 'og:image:alt',
			content: MATHEWS_ALGORITHM_LINK_PREVIEW.imageAlt,
		},
		{
			property: 'twitter:card',
			name: 'twitter:card',
			content: 'summary_large_image',
		},
		{ name: 'twitter:title', property: 'twitter:title', content: title },
		{
			name: 'twitter:description',
			property: 'twitter:description',
			content: MATHEWS_ALGORITHM_LINK_PREVIEW.description,
		},
		{
			name: 'twitter:image',
			property: 'twitter:image',
			content: absolutePreviewImage,
		},
		{
			name: 'twitter:image:alt',
			property: 'twitter:image:alt',
			content: MATHEWS_ALGORITHM_LINK_PREVIEW.imageAlt,
		},
		{ name: 'link-preview', content: getMathewsLinkPreviewContent() },
	]
}

export default function MathewsAlgorithmExperimentRoute() {
	return (
		<main className="container pb-24 pt-10">
			<div className="mx-auto flex w-full max-w-6xl flex-col gap-8">
				<header className="flex flex-col gap-5">
					<div>
						<h1 className="text-3xl font-semibold tracking-tight text-foreground">
							{i18n._("Mathews' Algorithm")}
						</h1>
						<div className="mt-3 space-y-4 text-base text-muted-foreground">
							<p>
								{i18n._(
									'Build a table of equivalent textual elements, then generate new sets by shifting left and reading down, and shifting right and reading up.',
								)}
							</p>
							<p>
								<Trans
									id="Based on <0>Harry Mathews's</0> algorithm, developed during Mathews's association with the <1>Oulipo writers.</1>"
									components={[
										<a
											key="mathews"
											href="https://en.wikipedia.org/wiki/Harry_Mathews"
											rel="noopener noreferrer"
											target="_blank"
										/>,
										<a
											key="oulipo"
											href="https://en.wikipedia.org/wiki/Oulipo"
											rel="noopener noreferrer"
											target="_blank"
										/>,
									]}
								/>
							</p>
						</div>
					</div>
					<div className="flex flex-wrap items-center gap-3">
						<Button asChild variant="outline">
							<a
								href={PDF_PATH}
								target="_blank"
								rel="noopener noreferrer"
								className="no-underline"
							>
								{i18n._(
									"Open a PDF of Mathews's essay explaining the algorithm",
								)}
							</a>
						</Button>
					</div>
				</header>

				<section
					aria-label={i18n._('Instructions')}
					className="rounded-lg border border-border bg-card/50 p-5"
				>
					<h2 className="text-lg font-semibold tracking-tight">
						{i18n._('Instructions')}
					</h2>
					<ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
						<li>
							{i18n._(
								'Put each set in a row. Arrange the elements so items in the same column have equivalent roles.',
							)}
						</li>
						<li>
							{i18n._(
								'Adjust table size or shift passes, or start from the included sample defaults.',
							)}
						</li>
						<li>
							{i18n._(
								'Read the generated sets from the two output panels and revise the table until the combinations carry.',
							)}
						</li>
					</ol>
				</section>

				<div id="mathews-algorithm-root">
					<ClientOnly>{() => <MathewsApp />}</ClientOnly>
				</div>
				<noscript>
					<p className="rounded-3xl border border-dashed border-border bg-muted/50 p-8 text-muted-foreground">
						{i18n._('Enable JavaScript to use the workbench.')}
					</p>
				</noscript>
			</div>
		</main>
	)
}
