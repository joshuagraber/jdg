import { useEffect } from 'react'
import { useFetcher } from 'react-router'
import '@joshuagraber/digital-poetics/styles'
import '#app/styles/digital-poetics.css'
import { WHEEL_POEM_LINK_PREVIEW } from '#app/content/experiments'
import WheelApp from '#app/digital-poetics/WheelApp.tsx'
import { getHints } from '#app/utils/client-hints.tsx'
import { type LinkPreviewHandle } from '#app/utils/link-preview'
import { type Route } from './+types'

function resolveWheelPoemImage(theme?: string | null) {
	return theme === 'dark'
		? WHEEL_POEM_LINK_PREVIEW.images.dark
		: WHEEL_POEM_LINK_PREVIEW.images.light
}

const getWheelPoemLinkPreviewContent = () =>
	JSON.stringify({
		url: WHEEL_POEM_LINK_PREVIEW.url,
		title: WHEEL_POEM_LINK_PREVIEW.title,
		description: WHEEL_POEM_LINK_PREVIEW.description,
		image: WHEEL_POEM_LINK_PREVIEW.images.light,
		imageLight: WHEEL_POEM_LINK_PREVIEW.images.light,
		imageDark: WHEEL_POEM_LINK_PREVIEW.images.dark,
		imageAlt: WHEEL_POEM_LINK_PREVIEW.imageAlt,
	})

export const handle: LinkPreviewHandle = {
	async linkPreview({ request }) {
		const hints = getHints(request)
		const hostname = new URL(request.url).hostname
		const image = resolveWheelPoemImage(hints.theme)
		return {
			url: WHEEL_POEM_LINK_PREVIEW.url,
			title: WHEEL_POEM_LINK_PREVIEW.title,
			description: WHEEL_POEM_LINK_PREVIEW.description,
			image,
			imageLight: WHEEL_POEM_LINK_PREVIEW.images.light,
			imageDark: WHEEL_POEM_LINK_PREVIEW.images.dark,
			imageAlt: WHEEL_POEM_LINK_PREVIEW.imageAlt,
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
	const previewImage = resolveWheelPoemImage(theme)
	const absolutePreviewImage =
		typeof ogURL === 'string' || ogURL instanceof URL
			? new URL(previewImage, ogURL).toString()
			: previewImage

	return [
		{
			title: `${WHEEL_POEM_LINK_PREVIEW.title} | JDG`,
		},
		{
			name: 'description',
			property: 'description',
			content: WHEEL_POEM_LINK_PREVIEW.description,
		},
		{
			property: 'og:title',
			name: 'og:title',
			content: `${WHEEL_POEM_LINK_PREVIEW.title} | JDG`,
		},
		{
			property: 'og:description',
			name: 'og:description',
			content: WHEEL_POEM_LINK_PREVIEW.description,
		},
		{ property: 'og:type', name: 'og:type', content: 'article' },
		{
			property: 'og:image',
			name: 'og:image',
			content: absolutePreviewImage,
		},
		{
			property: 'og:image:alt',
			name: 'og:image:alt',
			content: WHEEL_POEM_LINK_PREVIEW.imageAlt,
		},
		{
			property: 'twitter:card',
			name: 'twitter:card',
			content: 'summary_large_image',
		},
		{
			name: 'twitter:title',
			property: 'twitter:title',
			content: `${WHEEL_POEM_LINK_PREVIEW.title} | JDG`,
		},
		{
			name: 'twitter:description',
			property: 'twitter:description',
			content: WHEEL_POEM_LINK_PREVIEW.description,
		},
		{
			name: 'twitter:image',
			property: 'twitter:image',
			content: absolutePreviewImage,
		},
		{
			name: 'twitter:image:alt',
			property: 'twitter:image:alt',
			content: WHEEL_POEM_LINK_PREVIEW.imageAlt,
		},
		{
			name: 'link-preview',
			content: getWheelPoemLinkPreviewContent(),
		},
	]
}

export default function WheelPoemExperimentRoute() {
	const fetcher = useFetcher<{ ok: boolean; error?: string }>()

	useEffect(() => {
		if (fetcher.data?.ok === false)
			console.error('Wheel poem persistence request failed', fetcher.data.error)
	}, [fetcher.data])

	return (
		<div id="wheel-poem-root">
			<WheelApp
				onSave={(fields) => {
					void fetcher.submit(fields, {
						method: 'POST',
						action: '/resources/experiments/wheel-poem',
					})
				}}
			/>
		</div>
	)
}
