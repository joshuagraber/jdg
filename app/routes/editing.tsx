import { Link, type MetaFunction } from 'react-router'
import { siteCopy } from '#app/content/site-copy'
import { Trans } from '#app/i18n/trans.tsx'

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
					<Trans
						id="As an undergraduate, I became the founding executive editor of The Quaker. In graduate school, I served as fiction editor for <0><1>Hot Metal Bridge</1></0> and managing editor for <2><3>Aster(ix)</3></2>. After earning my degree, I became the founding fiction editor of <4>Word West Press</4>, working on an array of remarkable books across styles and genres."
						components={[
							<a
								href="https://en.wikipedia.org/wiki/Hot_Metal_Bridge_(journal)/"
								rel="noreferrer noopener"
								target="_blank"
							/>,
							<em />,
							<a
								href="https://asterixjournal.com/"
								rel="noreferrer noopener"
								target="_blank"
							/>,
							<em />,
							<a
								href="https://www.wordwest.co"
								rel="noreferrer noopener"
								target="_blank"
							/>,
						]}
					/>
				</p>
				<p>
					<Trans
						id="I’m available for freelance editorial work— <0>Say hello</0> or check out <1>my profile on Reedsy</1>."
						components={[
							<Link className="underline underline-offset-4" to="/contact" />,
							<a
								href="https://reedsy.com/joshua-graber"
								rel="noreferrer noopener"
								target="_blank"
							/>,
						]}
					/>
				</p>
			</section>
		</main>
	)
}
