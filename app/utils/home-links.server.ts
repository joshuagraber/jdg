import { resolveFragmentLinkPreview } from '#app/routes/fragments+/$slug.preview.server.ts'
import { withCardImage } from '#app/utils/card-image.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { matchLocalFragmentPreview } from '#app/utils/fragments.ts'
import { getStreamingLinkPreview } from '#app/utils/link-preview.server.ts'

export const HOME_LINK_SECTIONS = ['writing', 'editing', 'software'] as const

export type HomeLinkSection = (typeof HOME_LINK_SECTIONS)[number]

export async function getHomeLinkUrls(
	section?: HomeLinkSection,
): Promise<string[]> {
	const links = await prisma.homeLink.findMany({
		where: section ? { section } : undefined,
		select: { url: true },
		orderBy: section
			? [{ position: 'asc' }, { createdAt: 'desc' }]
			: [{ section: 'asc' }, { position: 'asc' }, { createdAt: 'desc' }],
	})

	return links.map((link) => link.url)
}

export async function getHomeLinkPreviews(
	urls: string[],
	origin: string,
	resolveLocal = false,
) {
	return Promise.all(
		urls.map(async (url) => {
			const fragment = matchLocalFragmentPreview(url, origin)
			if (fragment && resolveLocal) {
				// Resolve local cards before rendering so their titles also work without scripts.
				const data = await resolveFragmentLinkPreview(fragment).catch(
					() => null,
				)
				return {
					url,
					domain: fragment.url.hostname,
					preview:
						data &&
						withCardImage({
							title: data.title ?? undefined,
							description: data.description ?? undefined,
							image: data.image ?? undefined,
						}),
				}
			}
			if (fragment || !/^https?:\/\//i.test(url)) return { url }
			const domain = URL.parse(url)?.hostname
			if (!domain) return { url }
			const preview = getStreamingLinkPreview(url)
			return {
				url,
				domain,
				preview:
					preview instanceof Promise
						? preview.then((data) => data && withCardImage(data))
						: withCardImage(preview),
			}
		}),
	)
}
