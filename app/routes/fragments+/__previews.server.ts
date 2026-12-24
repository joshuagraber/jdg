import { type AppLoadContext } from 'react-router'
import { lightweightPublicPages } from '#app/utils/env.server.ts'
import { matchLocalFragmentPreview } from '#app/utils/fragments.ts'
import { readCachedLinkPreview } from '#app/utils/link-preview.server.ts'
import { type MdxPreviewMap } from '#app/utils/link-preview.ts'
import { resolveFragmentLinkPreview } from './$slug.preview.server.ts'

export async function getFragmentDocumentPreviews(
	urls: string[],
	request: Request,
	context?: AppLoadContext,
): Promise<MdxPreviewMap | undefined> {
	const requestUrl = new URL(request.url)
	if (
		!lightweightPublicPages() ||
		context?.isDataRequest ||
		requestUrl.searchParams.get('wheel') === 'router' ||
		!urls.length
	) {
		return undefined
	}

	const entries = await Promise.all(
		Array.from(new Set(urls), async (url) => {
			const fragment = matchLocalFragmentPreview(url, requestUrl.origin)
			const preview = fragment
				? await resolveFragmentLinkPreview(fragment).catch(() => null)
				: readCachedLinkPreview(url)
			return [
				url,
				{
					title: preview?.title ?? undefined,
					description: preview?.description ?? undefined,
					image: preview?.image ?? undefined,
					domain:
						fragment?.url.hostname ?? URL.parse(url)?.hostname ?? undefined,
				},
			] as const
		}),
	)
	return Object.fromEntries(entries)
}
