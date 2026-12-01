import { Link, type MetaFunction } from 'react-router'
import { siteCopy } from '#app/content/site-copy'

export const meta: MetaFunction = () => [
	{ title: `${siteCopy.editing.title} | ${siteCopy.site.name}` },
]

export default function EditingRoute() {
	return (
		<main className="container max-w-3xl pb-24 pt-8 md:pt-16">
			<header className="border-b border-border pb-12">
				<h1>{siteCopy.editing.title}</h1>
				<p className="mt-6 max-w-[65ch] text-body-md md:text-body-lg">
					{siteCopy.editing.intro}
				</p>
			</header>
			<section className="max-w-[65ch] space-y-6 py-12">
				<p>
					{siteCopy.editing.experienceBeforeHotMetal}
					<a
						href="https://en.wikipedia.org/wiki/Hot_Metal_Bridge_(journal)/"
						rel="noreferrer noopener"
						target="_blank"
					>
						<em>Hot Metal Bridge</em>
					</a>{' '}
					{siteCopy.editing.experienceBetweenHotMetalAsterix}
					<a
						href="https://asterixjournal.com/"
						rel="noreferrer noopener"
						target="_blank"
					>
						<em>Aster(ix)</em>
					</a>
					{siteCopy.editing.experienceBetweenAsterixWordWest}
					<a
						href="https://www.wordwest.co"
						rel="noreferrer noopener"
						target="_blank"
					>
						Word West Press
					</a>
					{siteCopy.editing.experienceAfterWordWest}
				</p>
				<p>
					{siteCopy.editing.availability}{' '}
					<Link className="underline underline-offset-4" to="/contact">
						{siteCopy.editing.sayHello}
					</Link>{' '}
					{siteCopy.editing.pressBeforeReedsy}
					<a
						href="https://reedsy.com/joshua-graber"
						rel="noreferrer noopener"
						target="_blank"
					>
						{siteCopy.editing.reedsyLink}
					</a>
					.
				</p>
			</section>
		</main>
	)
}
