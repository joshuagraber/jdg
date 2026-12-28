import { type ReactNode } from 'react'
import { Link } from 'react-router'
import { useHydrated } from 'remix-utils/use-hydrated'
import { getUiLocale, i18n } from '#app/i18n/index.ts'
import { useOptionalTheme } from '#app/routes/resources+/theme-switch.tsx'
import { type InternalLinkPreviewData } from '#app/utils/link-preview'
import { cn } from '#app/utils/misc.tsx'

interface InternalLinkPreviewProps {
	to: string
	data: InternalLinkPreviewData
	animation?: { light: string; dark: string }
	className?: string
	prefetch?: 'none' | 'intent'
	meta?: ReactNode
}

export function InternalLinkPreview({
	to,
	data,
	animation,
	className,
	prefetch = 'intent',
	meta,
}: InternalLinkPreviewProps) {
	const theme = useOptionalTheme()
	const hydrated = useHydrated()

	const {
		title,
		description,
		domain,
		url,
		image,
		imageLight,
		imageDark,
		imageAlt,
	} = data

	const themedImage =
		theme === 'dark'
			? (imageDark ?? image ?? imageLight ?? null)
			: (imageLight ?? image ?? imageDark ?? null)
	const resolvedImage = hydrated ? themedImage : (image ?? themedImage)
	const hasAny = Boolean(title || description || resolvedImage)
	const isInternal = url.startsWith('/')
	let fallbackLabel: string | null = null

	if (!domain && !isInternal) {
		try {
			const resolved = new URL(url, 'https://example.com')
			fallbackLabel =
				resolved.hostname === 'example.com' ? null : resolved.hostname
		} catch {
			fallbackLabel = null
		}
	}

	const domainLabel = !isInternal ? (domain ?? fallbackLabel) : null

	return (
		<Link
			to={to}
			prefetch={prefetch}
			className={cn(
				'jdg-link-preview',
				'group block cursor-pointer overflow-hidden rounded-md border border-primary no-underline transition-shadow focus:border-secondary-foreground',
				className,
				!hasAny && 'h-80 sm:h-44',
			)}
		>
			{!hasAny ? (
				<div className="flex h-full w-full items-center justify-center bg-secondary p-4 dark:bg-secondary/30">
					<span className="text-sm text-muted-foreground" lang={getUiLocale()}>
						{domain ?? fallbackLabel ?? i18n._('link')}
					</span>
				</div>
			) : (
				<div className="flex h-full flex-col sm:flex-row">
					{resolvedImage && (
						<picture className="relative block h-44 shrink-0 sm:h-auto sm:min-h-44 sm:w-[36%] sm:max-w-44">
							{data.squareSrcSet && (
								<source media="(min-width: 640px)" srcSet={data.squareSrcSet} />
							)}
							{animation && (
								<source
									type="image/avif"
									media="(prefers-reduced-motion: no-preference)"
									srcSet={
										resolvedImage === imageDark
											? animation.dark
											: animation.light
									}
									data-preview-light={animation.light}
									data-preview-dark={animation.dark}
								/>
							)}
							<img
								src={resolvedImage}
								data-preview-light={imageLight ?? undefined}
								data-preview-dark={imageDark ?? undefined}
								alt={imageAlt ?? title ?? ''}
								className="absolute inset-0 h-full w-full object-cover opacity-60 transition-opacity duration-300 group-hover:opacity-100 group-focus:opacity-100"
								loading="lazy"
							/>
						</picture>
					)}
					<div className="my-auto min-w-0 p-4 [overflow-wrap:anywhere]">
						{domainLabel && (
							<div className="text-sm text-muted-foreground">{domainLabel}</div>
						)}
						{title && (
							<p className="jdg-preview-title mt-2 text-xl font-semibold text-foreground">
								{title}
							</p>
						)}
						{description && (
							<p className="mt-2 line-clamp-2 text-body-sm text-muted-foreground">
								{description}
							</p>
						)}
						{meta && (
							<div className="mt-3 text-sm text-muted-foreground">{meta}</div>
						)}
					</div>
				</div>
			)}
		</Link>
	)
}
