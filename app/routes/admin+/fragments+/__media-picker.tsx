import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useFetcher } from 'react-router'
import { Button } from '#app/components/ui/button.tsx'
import { Input } from '#app/components/ui/input.tsx'
import { i18n } from '#app/i18n/index.ts'
import { type loader } from './media-picker'

type PickedMedia = {
	id: string
	url: string
	altText: string | null
	title: string | null
}

export type PickedImage = PickedMedia
export type PickedVideo = PickedMedia & {
	captionsUrl?: string | null
	captionsLanguage?: string | null
}

type MediaPickerProps = {
	onSelect: (item: PickedVideo) => void
	triggerLabel?: string
	disabled?: boolean
}

export function ImagePicker(props: MediaPickerProps) {
	return <MediaPicker {...props} media="image" />
}

export function VideoPicker(props: MediaPickerProps) {
	return <MediaPicker {...props} media="video" />
}

function MediaPicker({
	onSelect,
	triggerLabel = i18n._('Choose from library'),
	disabled = false,
	media,
}: MediaPickerProps & { media: 'image' | 'video' }) {
	const fetcher = useFetcher<typeof loader>()
	const [open, setOpen] = useState(false)
	const [query, setQuery] = useState('')
	const [page, setPage] = useState(1)
	const [waiting, setWaiting] = useState(true)
	const id = useId()
	const triggerRef = useRef<HTMLButtonElement>(null)
	const dialogRef = useRef<HTMLElement>(null)
	const searchRef = useRef<HTMLInputElement>(null)

	function load() {
		const params = new URLSearchParams({ media, page: String(page) })
		if (query.trim()) params.set('query', query.trim())
		void fetcher.load(`/admin/fragments/media-picker?${params}`)
		setWaiting(false)
	}

	useEffect(() => {
		if (open) searchRef.current?.focus()
	}, [open])

	useEffect(() => {
		if (!open) return
		const timer = window.setTimeout(load, query ? 250 : 0)
		return () => window.clearTimeout(timer)
		// Only load when the picker is opened or its filters change.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, page, query])

	function close() {
		setOpen(false)
		setQuery('')
		setPage(1)
		setWaiting(true)
		triggerRef.current?.focus()
	}

	function handleDialogKeyDown(event: KeyboardEvent<HTMLElement>) {
		if (event.key === 'Escape') {
			event.preventDefault()
			close()
			return
		}
		if (event.key !== 'Tab') return
		const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
			'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
		)
		if (!focusable?.length) return
		const first = focusable[0]!
		const last = focusable[focusable.length - 1]!
		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault()
			last.focus()
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault()
			first.focus()
		}
	}

	const loading = waiting || fetcher.state !== 'idle'
	const data = fetcher.data?.status === 'success' ? fetcher.data : undefined
	const totalPages = data
		? Math.max(1, Math.ceil(data.pagination.total / data.pagination.pageSize))
		: 1

	return (
		<>
			<Button
				ref={triggerRef}
				type="button"
				variant="outline"
				className="min-h-11"
				disabled={disabled}
				onClick={() => setOpen(true)}
			>
				{triggerLabel}
			</Button>
			{open ? (
				<div
					className="fixed inset-0 z-50 flex items-end bg-black/50 p-0 sm:items-center sm:justify-center sm:p-6"
					role="presentation"
					onMouseDown={(event) => {
						if (event.target === event.currentTarget) close()
					}}
				>
					<section
						ref={dialogRef}
						role="dialog"
						aria-modal="true"
						aria-labelledby={`${id}-title`}
						onKeyDown={handleDialogKeyDown}
						className="max-h-[90dvh] w-full overflow-y-auto rounded-t-2xl bg-background p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:max-w-2xl sm:rounded-2xl"
					>
						<div className="mb-4 flex items-center justify-between gap-4">
							<h2 id={`${id}-title`} className="text-lg font-semibold">
								{media === 'image'
									? i18n._('Choose an image')
									: i18n._('Choose a video')}
							</h2>
							<Button
								type="button"
								variant="ghost"
								className="min-h-11"
								onClick={close}
								aria-label={
									media === 'image'
										? i18n._('Close image picker')
										: i18n._('Close video picker')
								}
							>
								{i18n._('Close')}
							</Button>
						</div>
						<label className="sr-only" htmlFor={`${id}-search`}>
							{media === 'image'
								? i18n._('Search images')
								: i18n._('Search videos')}
						</label>
						<Input
							ref={searchRef}
							id={`${id}-search`}
							className="min-h-11"
							value={query}
							onChange={(event) => {
								setQuery(event.currentTarget.value)
								setPage(1)
								setWaiting(true)
							}}
							placeholder={
								media === 'image'
									? i18n._('Search by title or alt text')
									: i18n._('Search by title or description')
							}
							disabled={disabled}
						/>
						{loading ? (
							<p className="py-8 text-center text-sm text-muted-foreground">
								{media === 'image'
									? i18n._('Loading images…')
									: i18n._('Loading videos…')}
							</p>
						) : !data ? (
							<div className="flex flex-col items-center gap-3 py-8 text-center">
								<p role="alert" className="text-sm text-destructive">
									{media === 'image'
										? i18n._('Unable to load images.')
										: i18n._('Unable to load videos.')}
								</p>
								<Button
									type="button"
									variant="outline"
									className="min-h-11"
									disabled={disabled}
									onClick={load}
								>
									{i18n._('Retry')}
								</Button>
							</div>
						) : data.items.length ? (
							<div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
								{data.items.map((item) => (
									<Button
										key={item.id}
										type="button"
										variant="outline"
										className="block h-auto min-h-12 w-full overflow-hidden rounded-lg p-0 text-left font-normal hover:border-primary"
										onClick={() => {
											if (disabled) return
											onSelect(item)
											close()
										}}
									>
										{media === 'video' ? (
											<video
												src={`${item.url}#t=0.1`}
												preload="metadata"
												muted
												playsInline
												aria-hidden="true"
												className="aspect-video w-full bg-black object-contain"
											/>
										) : (
											<img
												src={item.url}
												alt={item.altText ?? ''}
												loading="lazy"
												className="aspect-square w-full object-cover"
											/>
										)}
										<span className="block truncate px-2 py-2 text-sm">
											{item.title ??
												item.altText ??
												(media === 'image'
													? i18n._('Untitled image')
													: i18n._('Untitled video'))}
										</span>
									</Button>
								))}
							</div>
						) : (
							<p className="py-8 text-center text-sm text-muted-foreground">
								{query.trim()
									? media === 'image'
										? i18n._('No images match “{query}”.', {
												query: query.trim(),
											})
										: i18n._('No videos match “{query}”.', {
												query: query.trim(),
											})
									: media === 'image'
										? i18n._('No images in your library yet.')
										: i18n._('No videos in your library yet.')}
							</p>
						)}
						{!loading && data && (page > 1 || totalPages > 1) ? (
							<div className="mt-4 flex items-center justify-between gap-3">
								<Button
									type="button"
									variant="outline"
									className="min-h-11"
									disabled={disabled || page <= 1}
									onClick={() => {
										setPage(page - 1)
										setWaiting(true)
										searchRef.current?.focus()
									}}
								>
									{i18n._('Previous')}
								</Button>
								<span className="text-sm text-muted-foreground">
									{i18n._('Page {page} of {totalPages}', { page, totalPages })}
								</span>
								<Button
									type="button"
									variant="outline"
									className="min-h-11"
									disabled={disabled || page >= totalPages}
									onClick={() => {
										setPage(page + 1)
										setWaiting(true)
										searchRef.current?.focus()
									}}
								>
									{i18n._('Next')}
								</Button>
							</div>
						) : null}
					</section>
				</div>
			) : null}
		</>
	)
}
