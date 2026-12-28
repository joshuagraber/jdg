import { prisma } from '#app/utils/db.server.ts'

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
