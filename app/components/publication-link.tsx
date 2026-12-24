import { Suspense } from 'react'
import { Await } from 'react-router'
import { type getHomeLinkPreviews } from '#app/utils/home-links.server.ts'
import { LinkPreviewStatic } from './link-preview-static.tsx'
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

	const fallback = (
		<LinkPreviewStatic
			url={url}
			description={url}
			className="h-80 w-full break-words sm:h-44"
		/>
	)
	function card(data: Awaited<typeof preview>) {
		return data ? (
			<LinkPreviewStatic
				url={url}
				domain={domain}
				title={data.title}
				description={data.description}
				image={data.image}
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
