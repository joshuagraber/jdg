import { cn } from '#app/utils/misc.tsx'

type MdxImageProps = {
	src: string
	alt?: string
	title?: string
	className?: string
	width?: number | string
	height?: number | string
}

export function MdxImage({
	src,
	alt = '',
	title,
	className,
	width,
	height,
}: MdxImageProps) {
	// Compute aspect ratio if we have numeric width/height
	const w = typeof width === 'string' ? Number(width) : width
	const h = typeof height === 'string' ? Number(height) : height
	const hasAspect = Boolean(w && h)
	const aspect = hasAspect ? `${w} / ${h}` : undefined

	return (
		<span
			className={cn(
				'relative block w-full overflow-hidden rounded-md',
				className,
			)}
			style={aspect ? { aspectRatio: aspect } : undefined}
		>
			<img
				src={src}
				alt={alt}
				title={title}
				className={hasAspect ? 'h-full w-full object-contain' : 'h-auto w-full'}
				{...(w && h ? { width: w, height: h } : {})}
				loading="lazy"
				decoding="async"
			/>
		</span>
	)
}
