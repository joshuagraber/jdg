import { Link, type MetaFunction } from 'react-router'
import { siteCopy } from '#app/content/site-copy'
import { i18n } from '#app/i18n/index.ts'

export const meta: MetaFunction = () => [
	{ title: i18n._('Software | Joshua D. Graber') },
]

type Project = {
	name: string
	url: string
	previewUrl?: string
	label: string
	preview?: 'iframe' | 'link'
	secondaryUrl?: string
	secondaryLabel?: string
}

const projects: Project[] = [
	{
		name: 'Police Data Accessibility Project',
		url: 'https://pdap.io',
		label: 'pdap.io',
		preview: 'iframe',
	},
	{
		name: 'Grant Investment Explorer',
		url: 'https://www.swpahub.org/about/grantinvestmentexplorer',
		previewUrl:
			'https://www.swpahub.org/about/grantinvestmentexplorer/#hub_map',
		label: 'swpahub.org',
		preview: 'iframe',
	},
	{
		name: 'Cool Molecules Media',
		url: 'https://coolmolecules.media',
		label: 'coolmolecules.media',
		preview: 'iframe',
	},
	{
		name: 'Aura',
		url: 'https://aura.com',
		label: 'aura.com',
		preview: 'link',
		secondaryUrl: 'https://my.aura.com',
		secondaryLabel: 'my.aura.com',
	},
] as const

function ProjectPreview({ project }: { project: Project }) {
	if (project.preview === 'link') return null

	return (
		<div className="hidden aspect-[16/9] overflow-hidden bg-secondary/40 dark:bg-secondary/20 sm:block">
			<iframe
				title={i18n._('{projectName} Project preview', {
					projectName: project.name,
				})}
				src={project.previewUrl ?? project.url}
				loading="lazy"
				className="block h-full w-full border-0"
				referrerPolicy="no-referrer"
			/>
		</div>
	)
}

export default function SoftwareRoute() {
	return (
		<main className="container max-w-5xl pb-24 pt-8 md:pt-16">
			<header className="max-w-3xl border-b border-border pb-12">
				<h1>{siteCopy.software.title}</h1>
				<div className="mt-6 max-w-[65ch] space-y-5">
					<p className="text-body-lg">{siteCopy.software.intro}</p>
					<p>{siteCopy.software.current}</p>
				</div>
			</header>
			<section aria-labelledby="projects-heading" className="py-12">
				<h2 id="projects-heading" className="mb-6 text-2xl">
					{siteCopy.software.projects}
				</h2>
				<ul className="grid gap-6 md:grid-cols-2">
					{projects.map((project) => (
						<li
							key={project.name}
							className={`min-w-0 overflow-hidden rounded-md border border-primary ${
								project.preview === 'iframe' ? 'md:col-span-2' : ''
							}`}
						>
							<div className="flex items-center justify-between gap-3 border-b border-primary p-4 sm:hidden">
								<p className="min-w-0 break-words font-sans text-xs uppercase tracking-widest text-muted-foreground">
									{project.label}
								</p>
							</div>
							<ProjectPreview project={project} />
							<div className="flex flex-wrap items-baseline justify-between gap-3 border-t-0 p-4 sm:border-t sm:border-primary">
								<h3 className="text-xl">{project.name}</h3>
								<div className="flex gap-4 font-sans text-sm">
									<a
										className="underline underline-offset-4"
										href={project.url}
										rel="noreferrer noopener"
										target="_blank"
									>
										{siteCopy.software.openLabel}
									</a>
									{project.secondaryUrl ? (
										<a
											className="underline underline-offset-4"
											href={project.secondaryUrl}
											rel="noreferrer noopener"
											target="_blank"
										>
											{project.secondaryLabel}
										</a>
									) : null}
								</div>
							</div>
						</li>
					))}
				</ul>
			</section>
			<footer className="max-w-3xl border-t border-border pt-8">
				<p>
					{siteCopy.software.availability}{' '}
					<Link className="underline underline-offset-4" to="/contact">
						{siteCopy.software.sayHello}
					</Link>
					.
				</p>
			</footer>
		</main>
	)
}
