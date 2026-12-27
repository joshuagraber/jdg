import { prisma } from '#app/utils/db.server.ts'
import {
	DEFAULT_PUBLICATION_LOCALE,
	getPublicFragments,
	isPublicationV2Enabled,
} from '#app/utils/publication-reader.server.ts'

export const recentFragmentCount = 4

export async function getRecentFragments(locale: string) {
	if (isPublicationV2Enabled()) {
		const posts = await getPublicFragments({ locale })
		return posts.slice(0, recentFragmentCount)
	}
	if (locale !== DEFAULT_PUBLICATION_LOCALE) return []

	return prisma.post.findMany({
		where: { publishAt: { not: null, lte: new Date() } },
		select: {
			title: true,
			slug: true,
			description: true,
			publishAt: true,
			previewTitle: true,
			previewDescription: true,
			previewImageId: true,
			previewImage: { select: { s3Key: true } },
		},
		orderBy: [{ publishAt: 'desc' }, { slug: 'asc' }],
		take: recentFragmentCount,
	})
}
