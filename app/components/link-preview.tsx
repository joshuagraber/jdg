import { useEffect, useMemo, useRef, useState } from 'react'
import { matchFragmentPreview } from '#app/utils/fragments.ts'
import { cn } from '#app/utils/misc.tsx'
import { Icon } from './ui/icon'

export interface LinkPreviewData {
	title?: string
	description?: string
	image?: string
	domain?: string
	url: string
}

interface LinkPreviewProps extends LinkPreviewData {
	className?: string
}

export function LinkPreview({
	url,
	className,
	title,
	description,
	image,
	domain,
}: LinkPreviewProps) {
	const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>(
		'loading',
	)
	const [data, setData] = useState<LinkPreviewData | null>(null)
	const abortRef = useRef<AbortController | null>(null)

	const requestUrl = useMemo(() => {
		// Skip responses already cached before fragment previews became no-store.
		const version = matchFragmentPreview(url) ? '&v=2' : ''
		return `/resources/link-preview?url=${encodeURIComponent(url)}${version}`
	}, [url])

	useEffect(() => {
		abortRef.current?.abort()
		const controller = new AbortController()
		abortRef.current = controller
		let didCancel = false
		setData(null)
		setStatus('loading')

		const timeout = setTimeout(() => controller.abort(), 6000)
		void (async () => {
			try {
				const res = await fetch(requestUrl, {
					headers: { Accept: 'application/json' },
					signal: controller.signal,
				})
				if (!res.ok) throw new Error(`Preview request failed: ${res.status}`)
				const json = (await res.json()) as LinkPreviewData
				if (!json?.url)
					throw new Error('Preview response did not include a URL')
				if (didCancel) return
				setData(json)
				setStatus('ready')
			} catch (error) {
				if (didCancel) return
				setStatus('fallback')
				console.error('Failed to fetch link preview', { error })
			} finally {
				clearTimeout(timeout)
			}
		})()

		return () => {
			didCancel = true
			clearTimeout(timeout)
			controller.abort()
		}
	}, [requestUrl])

	const previewData = {
		title: title ?? data?.title,
		description: description ?? data?.description,
		image: image ?? data?.image,
		domain: domain ?? data?.domain,
	}
	const hasPreview = Boolean(
		previewData.title || previewData.description || previewData.image,
	)
	const isLoading = status === 'loading' && !hasPreview

	return (
		<a
			href={url}
			target="_blank"
			rel="noopener noreferrer"
			className={cn(
				'jdg-link-preview',
				'group block cursor-pointer overflow-hidden rounded-md border border-primary no-underline transition-shadow focus:border-secondary-foreground',
				className,
				isLoading && 'h-80 sm:h-44',
			)}
		>
			{isLoading && (
				<div className="flex h-full w-full animate-pulse items-center justify-center bg-secondary p-4 dark:bg-secondary/30">
					{' '}
					<Icon
						className="h-16 w-16 text-secondary-foreground dark:text-primary"
						name="dots-horizontal"
					/>
				</div>
			)}
			{hasPreview && (
				<div className="flex flex-col sm:flex-row">
					{previewData.image && (
						<div className="h-44 flex-shrink-0 sm:h-44 sm:w-44">
							<img
								src={previewData.image}
								alt={previewData.title || ''}
								className="h-full w-full object-cover opacity-60 transition-opacity duration-300 group-hover:opacity-100 group-focus:opacity-100"
							/>
						</div>
					)}
					<div className="p-4">
						{previewData.domain && (
							<div className="text-sm text-muted-foreground">
								{previewData.domain}
							</div>
						)}
						{previewData.title && (
							<p className="mt-2 text-xl font-semibold text-foreground">
								{previewData.title}
							</p>
						)}
						{previewData.description && (
							<p className="mt-2 line-clamp-2 text-body-sm text-muted-foreground">
								{previewData.description}
							</p>
						)}
					</div>
				</div>
			)}
			{!isLoading && !hasPreview && (
				<div className="flex min-h-28 items-center gap-3 p-4">
					<Icon
						className="h-5 w-5 flex-shrink-0 text-muted-foreground"
						name="open-in-new-window"
					/>
					<span className="break-words text-body-sm text-muted-foreground">
						{url}
					</span>
				</div>
			)}
		</a>
	)
}
