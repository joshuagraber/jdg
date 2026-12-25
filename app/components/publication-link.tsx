import { Suspense } from 'react'
import { Await } from 'react-router'
import { type getHomeLinkPreviews } from '#app/utils/home-links.server.ts'
import {
	LinkPreviewFallback,
	LinkPreviewStatic,
} from './link-preview-static.tsx'
import { LinkPreview } from './link-preview.tsx'

type Publication = Awaited<ReturnType<typeof getHomeLinkPreviews>>[number]

export function PublicationLink({
	url,
	domain,
	preview,
	standalone,
}: Publication & { standalone?: boolean }) {
	if (!domain && !standalone)
		return <LinkPreview url={url} className="w-full" />

	const fallback = <LinkPreviewFallback url={url} className="w-full" />
	function card(data: Awaited<typeof preview>) {
		return data ? (
			<LinkPreviewStatic
				url={url}
				domain={domain}
				title={data.title}
				description={data.description}
				image={data.image ?? undefined}
				squareSrcSet={data.squareSrcSet}
				loading="eager"
				className="w-full"
			/>
		) : (
			fallback
		)
	}

	if (!(preview instanceof Promise)) return card(preview)
	return (
		<Suspense fallback={fallback}>
			<Await resolve={preview} errorElement={fallback}>
				{card}
			</Await>
		</Suspense>
	)
}
