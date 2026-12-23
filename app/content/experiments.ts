import { i18n } from '#app/i18n/index.ts'

type ThemeImages = { light: string; dark: string }

export type ExperimentPreviewConfig = {
	to: string
	url: string
	title: string
	description: string
	imageAlt: string
	animation?: ThemeImages
	images?: ThemeImages
}

function wheelPoemPreview(images: ThemeImages, animation?: ThemeImages) {
	return {
		images,
		animation,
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
	} satisfies ExperimentPreviewConfig
}

// Keep the original URLs for social cards and the link preview API.
export const WHEEL_POEM_LINK_PREVIEW = wheelPoemPreview({
	light: '/img/wheel-poem-preview_light.gif',
	dark: '/img/wheel-poem-preview_dark.gif',
})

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
	[
		wheelPoemPreview(
			{
				light: '/img/wheel-poem-preview_light.webp',
				dark: '/img/wheel-poem-preview_dark.webp',
			},
			{
				light: '/img/wheel-poem-preview_light.avif',
				dark: '/img/wheel-poem-preview_dark.avif',
			},
		),
		MATHEWS_ALGORITHM_LINK_PREVIEW,
	]
