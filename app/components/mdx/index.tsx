import { type MdxPreviewMap } from '#app/utils/link-preview.ts'
import { LinkPreview } from '../link-preview'
import { LinkPreviewFallback, LinkPreviewStatic } from '../link-preview-static'
import { MdxImage } from '../mdx-image'
import { YouTubeEmbed } from './youtube'

type MDXComponents = {
	youtube: (props: { id: string }) => JSX.Element
	LinkPreviewStatic: (
		props: React.ComponentProps<typeof LinkPreviewStatic>,
	) => JSX.Element
	LinkPreview: (props: React.ComponentProps<typeof LinkPreview>) => JSX.Element
	MdxImage: (props: React.ComponentProps<typeof MdxImage>) => JSX.Element
	// Back-compat for previously compiled content/components
	ClientOnlyImage: (props: React.ComponentProps<typeof MdxImage>) => JSX.Element
}

export const mdxComponents: MDXComponents = {
	// Directive components must match the directive name exactly
	youtube: ({ id }: { id: string }) => {
		return <YouTubeEmbed id={id} />
	},
	LinkPreviewStatic: (props) => <LinkPreviewStatic {...props} />,
	LinkPreview: (props) => <LinkPreview {...props} />,
	MdxImage: (props) => <MdxImage {...props} />,
	ClientOnlyImage: (props) => <MdxImage {...props} />,
} as const

export function getFragmentMdxComponents(
	previews?: MdxPreviewMap,
): MDXComponents {
	return {
		...mdxComponents,
		LinkPreview: (
			props: React.ComponentProps<typeof mdxComponents.LinkPreview>,
		) => {
			const preview =
				previews && Object.hasOwn(previews, props.url)
					? previews[props.url]
					: undefined
			const title = props.title ?? preview?.title
			const description = props.description ?? preview?.description
			const image = props.image ?? preview?.image
			if (!title && !description && !image) {
				return (
					<LinkPreviewFallback url={props.url} className={props.className} />
				)
			}
			return (
				<LinkPreviewStatic
					{...props}
					title={title}
					description={description}
					image={image}
					domain={props.domain ?? preview?.domain}
				/>
			)
		},
	}
}
