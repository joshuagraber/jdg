import { cachified, cache } from '#app/utils/cache.server.ts'
import { prisma } from '#app/utils/db.server'
import { getFragmentPreviewData } from '#app/utils/fragments.ts'
import {
	type InternalLinkPreviewData,
	type LinkPreviewHandleContext,
} from '#app/utils/link-preview'
import { internalPreviewCacheKey } from '#app/utils/preview-utils.server.ts'
import {
	DEFAULT_PUBLICATION_LOCALE,
	isPublicationV2Enabled,
	resolvePublicFragmentSlug,
} from '#app/utils/publication-reader.server.ts'

export async function resolveFragmentLinkPreview({
	params,
}: Pick<
	LinkPreviewHandleContext,
	'params'
>): Promise<InternalLinkPreviewData | null> {
	const locale = params.locale?.trim()
	const slug = params.locale === undefined ? params.slug : params.slug?.trim()
	if (!slug || locale === '' || locale === DEFAULT_PUBLICATION_LOCALE) {
		return null
	}

	if (isPublicationV2Enabled()) {
		const post = await resolvePublicFragmentSlug({ slug, locale })
		return post ? getFragmentPreviewData(post, post.locale) : null
	}

	if (locale) return null
	return cachified({
		key: internalPreviewCacheKey(slug),
		cache,
		ttl: 1000 * 60 * 10,
		swr: 1000 * 60 * 60,
		async getFreshValue(context) {
			const post = await prisma.post.findFirst({
				where: {
					slug,
					publishAt: { not: null, lte: new Date() },
				},
				select: {
					title: true,
					description: true,
					slug: true,
					previewTitle: true,
					previewDescription: true,
					previewImageId: true,
					previewImage: {
						select: { s3Key: true },
					},
				},
			})
			if (!post) {
				context.metadata.ttl = 0
				return null
			}
			return getFragmentPreviewData(post)
		},
	})
}
