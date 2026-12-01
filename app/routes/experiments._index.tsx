import { Link, type MetaFunction } from 'react-router'
import { HOME_EXPERIMENT_PREVIEWS } from '#app/content/experiments'
import { siteCopy } from '#app/content/site-copy'

export const meta: MetaFunction = () => [{ title: 'Experiments | Joshua D. Graber' }]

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
			<div className="divide-y divide-border">
				{HOME_EXPERIMENT_PREVIEWS.map((experiment) => (
					<article
						key={experiment.to}
						className="py-10 first:pt-0 last:pb-0"
					>
						<p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
							{siteCopy.experiments.category}
						</p>
						<h2 className="mt-3 font-serif text-2xl font-normal tracking-tight md:text-3xl">
							<Link
								to={experiment.to}
								className="no-underline underline-offset-4 hover:underline focus-visible:underline"
							>
								{experiment.title.replace(' Experiment', '')}
							</Link>
						</h2>
						<p className="mt-3 max-w-prose font-serif text-lg text-muted-foreground">
							{experiment.description}
						</p>
						<Link
							to={experiment.to}
							className="mt-5 inline-block text-base no-underline underline-offset-4 hover:underline focus-visible:underline"
						>
							{siteCopy.experiments.enter} →
						</Link>
					</article>
				))}
			</div>
		</main>
	)
}
