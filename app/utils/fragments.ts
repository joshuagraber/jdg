import { matchRoutes } from 'react-router'
import { type InternalLinkPreviewData } from '#app/utils/link-preview.ts'
import { getPostImageSource } from '#app/utils/misc.tsx'
import { getPublicFragmentPath } from '#app/utils/public-fragment-seo.ts'

export const FRAGMENTS_POSTS_PER_PAGE = 5
const fragmentPreviewRoutes = [
	{ path: '/fragments/:locale/:slug' },
	{ path: '/fragments/:slug' },
]

type FragmentPreviewPost = {
	slug: string
	title: string
	description: string | null
	previewTitle: string | null
	previewDescription: string | null
	previewImageId: string | null
	previewImage: {
		s3Key: string | null
	} | null
}

export function getFragmentPreviewData(
	post: FragmentPreviewPost,
	locale = 'en',
): InternalLinkPreviewData {
	const image = post.previewImageId
		? getPostImageSource(post.previewImageId, {
				s3Key: post.previewImage?.s3Key ?? null,
			})
		: null

	return {
		url: getPublicFragmentPath(locale, post.slug),
		title: post.previewTitle?.trim() || post.title,
		description: post.previewDescription?.trim() || post.description,
		image,
		domain: null,
	}
}

export function matchFragmentPreview(value: string, origin?: string) {
	let url: URL
	try {
		url = value.startsWith('/')
			? new URL(value, origin ?? 'https://www.joshuadgraber.com')
			: new URL(value)
	} catch {
		return null
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return null

	const params = matchRoutes(fragmentPreviewRoutes, url.pathname)?.[0]?.params
	return params ? { url, params } : null
}

export function matchLocalFragmentPreview(value: string, origin: string) {
	const fragment = matchFragmentPreview(value, origin)
	if (!fragment) return null
	const url = fragment.url
	return url.origin === origin ||
		url.hostname === 'www.joshuadgraber.com' ||
		url.hostname === 'joshuadgraber.com'
		? fragment
		: null
}
