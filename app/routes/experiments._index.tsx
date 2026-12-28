import { type MetaFunction } from 'react-router'
import { InternalLinkPreview } from '#app/components/link-preview-internal'
import { HOME_EXPERIMENT_PREVIEWS } from '#app/content/experiments'
import { siteCopy } from '#app/content/site-copy'
import { i18n } from '#app/i18n/index.ts'

export const meta: MetaFunction = () => [
	{ title: i18n._('Experiments | Joshua D. Graber') },
]

export default function ExperimentsIndexRoute() {
	return (
		<main className="container max-w-3xl pb-24 pt-10 md:pt-16">
			<header className="mb-12 border-b border-border pb-10">
				<h1 className="font-serif text-4xl font-normal tracking-tight md:text-5xl">
					{siteCopy.experiments.title}
				</h1>
				<p className="mt-4 max-w-prose font-serif text-lg text-muted-foreground md:text-xl">
					{siteCopy.experiments.intro}
				</p>
			</header>
			<ul className="grid gap-4">
				{HOME_EXPERIMENT_PREVIEWS.map((experiment) => (
					<li key={experiment.to}>
						<InternalLinkPreview
							to={experiment.to}
							animation={experiment.animation}
							data={{
								url: experiment.url,
								title: experiment.title,
								description: experiment.description,
								imageLight: experiment.images?.light ?? null,
								imageDark: experiment.images?.dark ?? null,
								imageAlt: experiment.imageAlt,
							}}
							className="h-full w-full"
							meta={
								<span className="flex flex-wrap items-center gap-x-2 gap-y-1">
									<span>{siteCopy.experiments.category}</span>
									<span aria-hidden="true">·</span>
									<span>{siteCopy.experiments.enter} →</span>
								</span>
							}
						/>
					</li>
				))}
			</ul>
		</main>
	)
}
