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

export function getHomeLinkPreviews(urls: string[], origin: string) {
	return urls.map((url) => {
		// Keep fragment lookups on the publication-aware resource route.
		if (!/^https?:\/\//i.test(url) || matchLocalFragmentPreview(url, origin))
			return { url }
		const domain = URL.parse(url)?.hostname
		if (!domain) return { url }
		return { url, domain, preview: getStreamingLinkPreview(url) }
	})
}
