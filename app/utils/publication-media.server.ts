/* eslint-disable import/consistent-type-specifier-style -- Node's native TypeScript runner must erase type-only imports completely. */
import { createProcessor } from '@mdx-js/mdx'
import matter from 'gray-matter'
import type { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import type { Node } from 'unist'
import { visit } from 'unist-util-visit'
import { i18n } from '#app/i18n/index.ts'

type MediaAsset = {
	id: string
	s3Key: string
	contentType: string
	deletedAt: Date | null
	captions?: { language: string } | null
}

export const mediaAssetSelect = {
	id: true,
	s3Key: true,
	contentType: true,
	deletedAt: true,
} as const

export const mediaVideoAssetSelect = {
	...mediaAssetSelect,
	captions: { select: { language: true } },
} as const

type MediaReference = {
	type: 'image' | 'video'
	field: 'id' | 's3Key'
	value: string
	requiresCaptions?: true
}

const siteOrigin = 'https://www.joshuadgraber.com'

function parseUrl(value: string, base?: string) {
	try {
		const url = new URL(value, base)
		return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
	} catch {
		return null
	}
}

export function getManagedMediaReference(value: string): MediaReference | null {
	const input = value.trim()
	const url = parseUrl(input, input.startsWith('/') ? siteOrigin : undefined)
	if (!url) return null

	const route =
		/^\/resources\/post-(images|videos|video-captions)\/([^/]+)\/?$/.exec(
			url.pathname,
		)
	const site = process.env.SITE_URL && parseUrl(process.env.SITE_URL)
	try {
		if (
			route?.[2] &&
			(url.origin === siteOrigin ||
				url.hostname === 'joshuadgraber.com' ||
				(site && url.origin === site.origin))
		) {
			return {
				type: route[1] === 'images' ? 'image' : 'video',
				field: 'id',
				value: decodeURIComponent(route[2]),
				...(route[1] === 'video-captions' && {
					requiresCaptions: true as const,
				}),
			}
		}

		for (const rawBase of [
			process.env.VIDEO_ASSET_BASE_URL,
			process.env.ASSET_BASE_URL,
		]) {
			const base = rawBase && parseUrl(rawBase.trim())
			if (!base || url.origin !== base.origin) continue
			const prefix = base.pathname.replace(/\/$/, '') + '/'
			if (!url.pathname.startsWith(prefix)) continue
			const key = decodeURIComponent(url.pathname.slice(prefix.length))
			if (/^(?:images|videos)\/.+/.test(key)) {
				return {
					type: key.startsWith('images/') ? 'image' : 'video',
					field: 's3Key',
					value: key,
				}
			}
		}
	} catch {
		// Malformed escapes never resolve to a storage key.
	}
	return null
}

export function readStaticAttribute({ value }: MdxJsxAttribute) {
	if (typeof value === 'string') return value
	const statement = value?.data?.estree?.body[0]
	if (statement?.type !== 'ExpressionStatement') return null

	const { expression } = statement
	if (expression.type === 'Literal' && typeof expression.value === 'string')
		return expression.value
	if (expression.type === 'TemplateLiteral' && !expression.expressions.length)
		return expression.quasis[0]?.value.cooked ?? null
	return null
}

function* sourceSetUrls(value: string) {
	const candidate = /[, \t\n\r\f]*([^, \t\n\r\f][^ \t\n\r\f]*)/y
	let match: RegExpExecArray | null
	while ((match = candidate.exec(value))) {
		const url = match[1]
		if (!url) continue
		// Commas inside URLs are allowed. Trailing commas delimit bare candidates.
		yield url.replace(/,+$/, '')
		if (url.endsWith(',')) continue
		const delimiter = value.indexOf(',', candidate.lastIndex)
		if (delimiter === -1) return
		candidate.lastIndex = delimiter + 1
	}
}

type MediaNode = Node & {
	url?: string
	name?: string
	identifier?: string
	attributes?:
		| (MdxJsxAttribute | MdxJsxExpressionAttribute)[]
		| { image?: string }
}

export function collectManagedMedia(tree: Node) {
	const urls = new Set<string>()
	const linkedIdentifiers = new Set<string>()
	const definitions = new Map<string, string>()
	visit(tree, (node: MediaNode) => {
		const { type, url, identifier, attributes } = node
		if ((type === 'image' || type === 'link') && url) urls.add(url)
		if (
			type === 'definition' &&
			identifier &&
			url &&
			!definitions.has(identifier)
		)
			definitions.set(identifier, url)
		if ((type === 'imageReference' || type === 'linkReference') && identifier)
			linkedIdentifiers.add(identifier)
		if (type === 'leafDirective' && node.name === 'preview') {
			if (!Array.isArray(attributes) && attributes?.image)
				urls.add(attributes.image)
		}
		if (
			(type === 'mdxJsxTextElement' || type === 'mdxJsxFlowElement') &&
			Array.isArray(attributes)
		) {
			for (const attribute of attributes) {
				if (attribute.type !== 'mdxJsxAttribute') continue
				const value = readStaticAttribute(attribute)
				if (!value) continue
				const name = attribute.name.toLowerCase()
				if (name === 'srcset' || name === 'imagesrcset') {
					for (const url of sourceSetUrls(value)) urls.add(url)
				} else if (['src', 'href', 'poster', 'image'].includes(name)) {
					urls.add(value)
				}
			}
		}
	})
	for (const identifier of linkedIdentifiers) {
		const url = definitions.get(identifier)
		if (url) urls.add(url)
	}
	return [...urls].flatMap((url) => getManagedMediaReference(url) ?? [])
}

export function parseManagedMedia(content: string) {
	const processor = createProcessor().use(remarkGfm).use(remarkDirective)
	return collectManagedMedia(processor.parse(matter(content).content))
}

export function resolveMediaManifest(
	references: MediaReference[],
	previewImageId: string | null | undefined,
	images: MediaAsset[],
	videos: MediaAsset[],
	{ includeHidden = false } = {},
) {
	const imageEntries: { imageId: string; kind: 'body' | 'preview' }[] = []
	const videoEntries: { videoId: string }[] = []
	const issues = new Set<string>()
	const bodyImages = new Set<string>()
	const bodyVideos = new Set<string>()

	function unavailable(asset: MediaAsset, type: MediaReference['type']) {
		if (includeHidden) return false
		return (
			!asset.s3Key.trim() ||
			!asset.contentType.startsWith(`${type}/`) ||
			asset.deletedAt
		)
	}

	for (const { field, value, type, requiresCaptions } of references) {
		const assets = type === 'image' ? images : videos
		const matches = assets.filter((asset) => asset[field] === value)
		if (matches.length === 0)
			issues.add(
				type === 'image'
					? i18n._('The image "{value}" was not found.', { value })
					: i18n._('The video "{value}" was not found.', { value }),
			)
		for (const asset of matches) {
			if (requiresCaptions && !asset.captions) {
				issues.add(
					i18n._('The captions for video "{value}" were not found.', { value }),
				)
				continue
			}
			if (unavailable(asset, type)) {
				issues.add(
					type === 'image'
						? i18n._(
								'The image "{value}" is unavailable. Replace it in the content.',
								{ value },
							)
						: i18n._(
								'The video "{value}" is unavailable. Replace it in the content.',
								{ value },
							),
				)
				continue
			}
			;(type === 'image' ? bodyImages : bodyVideos).add(asset.id)
		}
	}
	for (const imageId of bodyImages) imageEntries.push({ imageId, kind: 'body' })
	for (const videoId of bodyVideos) videoEntries.push({ videoId })
	if (previewImageId) {
		const preview = images.find((image) => image.id === previewImageId)
		if (!preview || unavailable(preview, 'image')) {
			issues.add(
				i18n._('The link preview image is unavailable. Select another image.'),
			)
		} else {
			imageEntries.push({ imageId: previewImageId, kind: 'preview' })
		}
	}
	return { images: imageEntries, videos: videoEntries, issues: [...issues] }
}
