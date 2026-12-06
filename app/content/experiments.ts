import { i18n } from '#app/i18n/index.ts'

export type ExperimentPreviewConfig = {
	to: string
	url: string
	title: string
	description: string
	imageAlt: string
	images?: {
		light: string
		dark: string
	}
}

export const WHEEL_POEM_LINK_PREVIEW = {
	to: '/experiments/wheel-poem',
	url: '/experiments/wheel-poem',
	get title() {
		return i18n._('Wheel Poem Generator')
	},
	get description() {
		return i18n._(
			'Generate aleatory poetry by distributing any text across spinning concentric wheels.',
		)
	},
	get imageAlt() {
		return i18n._('Wheel Poem experiment interface preview')
	},
	images: {
		light: '/img/wheel-poem-preview_light.gif',
		dark: '/img/wheel-poem-preview_dark.gif',
	},
} satisfies ExperimentPreviewConfig

export const MATHEWS_ALGORITHM_LINK_PREVIEW = {
	to: '/experiments/mathews-algorithm',
	url: '/experiments/mathews-algorithm',
	get title() {
		return i18n._("Mathews's Algorithm Playground")
	},
	get description() {
		return i18n._(
			'Build equivalent sets, apply Harry Mathews-inspired cyclic shifts, and read the generated combinations.',
		)
	},
	get imageAlt() {
		return i18n._("Mathews's Algorithm experiment interface preview")
	},
	images: {
		light: '/img/mathews-preview_light.webp',
		dark: '/img/mathews-preview_dark.webp',
	},
} satisfies ExperimentPreviewConfig

export const HOME_EXPERIMENT_PREVIEWS: ReadonlyArray<ExperimentPreviewConfig> =
	[WHEEL_POEM_LINK_PREVIEW, MATHEWS_ALGORITHM_LINK_PREVIEW]
