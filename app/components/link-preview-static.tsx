import { getUiLocale, i18n } from '#app/i18n/index.ts'
import { cn } from '#app/utils/misc.tsx'

export interface LinkPreviewStaticProps {
	url: string
	title?: string
	description?: string
	image?: string
	squareSrcSet?: string
	loading?: 'eager' | 'lazy'
	domain?: string
	className?: string
}

export function LinkPreviewStatic({
	url,
	title,
	description,
	image,
	squareSrcSet,
	loading = 'lazy',
	domain,
	className,
}: LinkPreviewStaticProps) {
	const hasAny = Boolean(title || description || image)

	let fallbackHost: string | null = null
	try {
		fallbackHost = new URL(url).hostname
	} catch {
		fallbackHost = null
	}

	return (
		<a
			href={url}
			target="_blank"
			rel="noopener noreferrer"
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
						{fallbackHost ?? i18n._('link')}
					</span>
				</div>
			) : (
				<LinkPreviewContent
					title={title}
					description={description}
					image={image}
					squareSrcSet={squareSrcSet}
					loading={loading}
					domain={domain}
				/>
			)}
		</a>
	)
}

export function LinkPreviewContent({
	title,
	description,
	image,
	squareSrcSet,
	loading,
	domain,
}: Omit<LinkPreviewStaticProps, 'url' | 'className'>) {
	return (
		<div className="flex h-full flex-col sm:flex-row">
			{image && (
				<picture className="relative block h-44 shrink-0 sm:h-auto sm:min-h-44 sm:w-[36%] sm:max-w-44">
					{squareSrcSet && (
						<source media="(min-width: 640px)" srcSet={squareSrcSet} />
					)}
					<img
						src={image}
						alt={title || ''}
						className="absolute inset-0 h-full w-full object-cover opacity-60 transition-opacity duration-300 group-hover:opacity-100 group-focus:opacity-100"
						loading={loading}
					/>
				</picture>
			)}
			<div className="my-auto min-w-0 p-4 [overflow-wrap:anywhere]">
				{domain && (
					<div className="text-sm text-muted-foreground">{domain}</div>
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
			</div>
		</div>
	)
}

export function LinkPreviewFallback({
	url,
	className,
}: Pick<LinkPreviewStaticProps, 'url' | 'className'>) {
	return (
		<LinkPreviewStatic
			url={url}
			description={url}
			className={cn('h-80 break-words sm:h-44', className)}
		/>
	)
}
