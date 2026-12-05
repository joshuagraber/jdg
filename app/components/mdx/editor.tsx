import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useFetcher } from 'react-router'
import { mdxComponents } from '#app/components/mdx/index.tsx'
import { useMDXComponent } from '#app/components/mdx/runtime.ts'
import { Button } from '#app/components/ui/button.tsx'
import { Input } from '#app/components/ui/input.tsx'
import { Label } from '#app/components/ui/label.tsx'
import { Textarea } from '#app/components/ui/textarea.tsx'
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from '#app/components/ui/tooltip.tsx'
import {
	ImagePicker,
	type PickedImage,
	VideoPicker,
} from '#app/routes/admin+/fragments+/__media-picker.tsx'
import { cn } from '#app/utils/misc.tsx'

type MDXEditorProps = {
	markdown: string
	onChange: (value: string) => void
	textareaId?: string
	className?: string
	diffSource?: string
	imageUploadHandler: (file: File, altText: string) => Promise<string>
	videoUploadHandler?: (
		file: File,
		altText: string,
		title?: string,
	) => Promise<string>
	onUploadingChange?: (isUploading: boolean) => void
	videoRecovery?: {
		value: PendingVideo | null
		onChange: (video: PendingVideo | null) => void
		onInsert: (markdown: string) => void
	}
}

type SelectionRange = { start: number; end: number }

type ImageUpload = {
	file: File
	altText: string
	result?: { url: string } | { error: string }
}

type ImageUploadBatch = {
	range: SelectionRange
	entries: ImageUpload[]
	uploadingIndex?: number
}

export type PendingVideo = {
	range: SelectionRange
	source: { fileName: string } | { url: string; label: string } | null
	title: string
	description: string
	transcript: string
}

function imageAltFromFilename(file: File) {
	return file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')
}

function transferredImages(transfer: DataTransfer) {
	return Array.from(transfer.files).filter((file) =>
		file.type.startsWith('image/'),
	)
}

function imageMarkdown({ url, altText }: { url: string; altText: string }) {
	return `![${escapeMarkdownImageAlt(altText)}](${escapeMarkdownImageUrl(url)})`
}

export function escapeMarkdownImageAlt(value: string) {
	return value.replace(/[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g, '\\$&')
}

export function escapeMarkdownImageUrl(value: string) {
	return value.replaceAll('(', '%28').replaceAll(')', '%29')
}

export function escapeMdxVideoText(value: string) {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('"', '&quot;')
		.replaceAll('<', '&lt;')
		.replaceAll('{', '&#123;')
		.replaceAll('}', '&#125;')
}

function videoMarkdown(
	url: string,
	{ title, description, transcript }: PendingVideo,
) {
	const caption = description.trim()
	const text = transcript.trim()
	const video = `<video controls playsInline src="${escapeMdxVideoText(url)}" title="${escapeMdxVideoText(title.trim())}" className="h-auto w-full" />`
	const figcaption = caption
		? `
  <figcaption>{${JSON.stringify(caption)}}</figcaption>`
		: ''
	const transcriptBlock = text
		? `
<details>
  <summary>Transcript</summary>
  <div className="whitespace-pre-wrap">{${JSON.stringify(text)}}</div>
</details>`
		: ''
	return `<figure>
  ${video}${figcaption}
</figure>${transcriptBlock}`
}

export function MDXEditorComponent({
	markdown,
	onChange,
	textareaId,
	className,
	imageUploadHandler,
	videoUploadHandler,
	onUploadingChange,
	videoRecovery,
}: MDXEditorProps) {
	const textareaRef = useRef<HTMLTextAreaElement>(null)
	const markdownRef = useRef(markdown)
	const imageQueueId = useId()
	const fileInputRef = useRef<HTMLInputElement>(null)
	const uploadButtonRef = useRef<HTMLButtonElement>(null)
	const videoEditorId = useId()
	const videoButtonRef = useRef<HTMLButtonElement>(null)
	const videoTitleRef = useRef<HTMLInputElement>(null)
	const videoUploadInputRef = useRef<HTMLInputElement>(null)
	const firstAltRef = useRef<HTMLInputElement>(null)
	const imageQueueHeadingRef = useRef<HTMLHeadingElement>(null)
	const previewFetcher = useFetcher<PreviewResponse>()
	const previewSubmitRef = useRef(previewFetcher.submit)
	const [mode, setMode] = useState<'edit' | 'preview'>('edit')
	const [isUploading, setIsUploading] = useState(false)
	const [imageBatch, setImageBatch] = useState<ImageUploadBatch | null>(null)
	const [mediaStatus, setMediaStatus] = useState('')
	const [localVideoDraft, setLocalVideoDraft] = useState<PendingVideo | null>(
		null,
	)
	const [videoFile, setVideoFile] = useState<File | null>(null)
	const [videoError, setVideoError] = useState<string | null>(null)
	const videoDraft = videoRecovery ? videoRecovery.value : localVideoDraft
	const setVideoDraft = videoRecovery?.onChange ?? setLocalVideoDraft
	const videoOpen = videoDraft !== null
	const wasVideoOpen = useRef(false)
	const [previewCode, setPreviewCode] = useState<string | null>(null)
	const [previewError, setPreviewError] = useState<string | null>(null)
	const editorLocked = isUploading || imageBatch !== null || videoOpen
	const libraryVideo =
		videoDraft?.source && 'url' in videoDraft.source ? videoDraft.source : null
	const selectedVideoFile =
		videoDraft?.source &&
		'fileName' in videoDraft.source &&
		videoDraft.source.fileName === videoFile?.name
			? videoFile
			: null
	const missingVideoFile =
		videoDraft?.source && 'fileName' in videoDraft.source && !selectedVideoFile
	useEffect(() => {
		if (videoOpen !== wasVideoOpen.current) onUploadingChange?.(videoOpen)
		wasVideoOpen.current = videoOpen
	}, [onUploadingChange, videoOpen])
	const editingImageAltText =
		imageBatch &&
		!isUploading &&
		imageBatch.entries.every(({ result }) => !result)

	useEffect(() => {
		markdownRef.current = markdown
	}, [markdown])

	useEffect(() => {
		previewSubmitRef.current = previewFetcher.submit
	}, [previewFetcher.submit])

	useEffect(() => {
		if (previewFetcher.data?.status === 'success') {
			setPreviewCode(previewFetcher.data.code)
			setPreviewError(null)
		} else if (previewFetcher.data?.status === 'error') {
			setPreviewCode(null)
			setPreviewError(previewFetcher.data.message)
		}
	}, [previewFetcher.data])

	useEffect(() => {
		if (mode !== 'preview') return
		const timer = setTimeout(() => {
			const formData = new FormData()
			formData.set('markdown', markdown)
			void previewSubmitRef.current(formData, {
				method: 'POST',
				action: '/admin/fragments/preview',
			})
		}, 300)
		return () => clearTimeout(timer)
	}, [markdown, mode])

	function replaceSelection(
		getNext: (selection: string) => {
			text: string
			selectionStart?: number
			selectionEnd?: number
		},
	) {
		if (editorLocked) return
		const textarea = textareaRef.current
		if (!textarea) return

		const start = textarea.selectionStart
		const end = textarea.selectionEnd
		const selection = markdown.slice(start, end)
		const next = getNext(selection)
		const value = markdown.slice(0, start) + next.text + markdown.slice(end)

		onChange(value)
		window.requestAnimationFrame(() => {
			textarea.focus()
			textarea.setSelectionRange(
				start + (next.selectionStart ?? next.text.length),
				start + (next.selectionEnd ?? next.text.length),
			)
		})
	}

	function wrapSelection(prefix: string, suffix = prefix, fallback = 'text') {
		replaceSelection((selection) => {
			const content = selection || fallback
			return {
				text: `${prefix}${content}${suffix}`,
				selectionStart: prefix.length,
				selectionEnd: prefix.length + content.length,
			}
		})
	}

	function insertBlock(text: string) {
		replaceSelection((selection) => {
			const block = selection ? text.replace('__content__', selection) : text
			const prefix = markdown && !markdown.endsWith('\n') ? '\n\n' : ''
			return { text: `${prefix}${block}\n\n` }
		})
	}

	function getSelectionRange(): SelectionRange {
		const textarea = textareaRef.current
		return textarea
			? { start: textarea.selectionStart, end: textarea.selectionEnd }
			: { start: markdownRef.current.length, end: markdownRef.current.length }
	}

	function focusAfterUpload(range: SelectionRange) {
		window.requestAnimationFrame(() => {
			const textarea = textareaRef.current
			if (textarea) {
				textarea.focus()
				textarea.setSelectionRange(range.start, range.end)
			} else {
				uploadButtonRef.current?.focus()
			}
		})
	}

	function insertAtRange(
		insertion: string,
		range: SelectionRange,
		onInsert?: (markdown: string) => void,
	) {
		const currentMarkdown = markdownRef.current
		const value =
			currentMarkdown.slice(0, range.start) +
			insertion +
			currentMarkdown.slice(range.end)
		if (value !== currentMarkdown) {
			markdownRef.current = value
			if (!onInsert) onChange(value)
		}
		onInsert?.(value)
		return { start: range.start, end: range.start + insertion.length }
	}

	function queueImages(files: ArrayLike<File> | null) {
		if (editorLocked || !files?.length) return
		setImageBatch({
			range: getSelectionRange(),
			entries: Array.from(files, (file) => ({
				file,
				altText: imageAltFromFilename(file),
			})),
		})
		setMediaStatus('')
		onUploadingChange?.(true)
		window.requestAnimationFrame(() => firstAltRef.current?.focus())
	}

	function closeImageBatch(range: SelectionRange) {
		setImageBatch(null)
		onUploadingChange?.(false)
		focusAfterUpload(range)
	}

	async function uploadImages(retryIndex?: number) {
		if (!imageBatch || isUploading) return
		const entries = [...imageBatch.entries]
		let range = imageBatch.range
		setIsUploading(true)
		for (const [index, entry] of entries.entries()) {
			if (retryIndex === undefined ? entry.result : index !== retryIndex)
				continue
			setImageBatch({
				...imageBatch,
				entries: [...entries],
				uploadingIndex: index,
			})
			setMediaStatus(`Uploading ${entry.file.name}.`)
			const altText = entry.altText.trim()
			try {
				const url = await imageUploadHandler(entry.file, altText)
				entries[index] = { ...entry, altText, result: { url } }
			} catch (error) {
				const message =
					error instanceof Error ? error.message : 'Image upload failed'
				entries[index] = { ...entry, result: { error: message } }
				continue
			}
			const uploaded = entries.flatMap(({ altText, result }) =>
				result && 'url' in result
					? [imageMarkdown({ altText, url: result.url })]
					: [],
			)
			// Replace the batch's Markdown so retries keep the selected file order.
			range = insertAtRange(uploaded.join('\n\n'), range)
		}

		setIsUploading(false)
		const failed = entries.filter(
			({ result }) => result && 'error' in result,
		).length
		if (failed === 0) {
			setMediaStatus(
				entries.length === 1
					? 'Image inserted.'
					: `${entries.length} images inserted.`,
			)
			closeImageBatch({ start: range.end, end: range.end })
		} else {
			setImageBatch({ entries, range })
			setMediaStatus(
				failed === 1
					? 'One image upload failed.'
					: `${failed} image uploads failed.`,
			)
			window.requestAnimationFrame(() => imageQueueHeadingRef.current?.focus())
		}
	}

	function openVideoEditor() {
		if (editorLocked) return
		setVideoDraft({
			range: getSelectionRange(),
			source: null,
			title: '',
			description: '',
			transcript: '',
		})
		setMediaStatus('')
		window.requestAnimationFrame(() => videoUploadInputRef.current?.focus())
	}

	function closeVideoEditor(range: SelectionRange) {
		setVideoFile(null)
		setVideoError(null)
		if (textareaRef.current) {
			focusAfterUpload(range)
		} else {
			window.requestAnimationFrame(() => videoButtonRef.current?.focus())
		}
	}

	async function insertVideo() {
		if (!videoDraft || isUploading) return
		const { range } = videoDraft
		setVideoError(null)
		try {
			let url = libraryVideo?.url
			if (selectedVideoFile && videoUploadHandler) {
				setIsUploading(true)
				setMediaStatus(`Uploading ${selectedVideoFile.name}.`)
				url = await videoUploadHandler(
					selectedVideoFile,
					videoDraft.description.trim(),
					videoDraft.title.trim(),
				)
			}
			if (!url) return
			const before = markdownRef.current.slice(0, range.start)
			const after = markdownRef.current.slice(range.end)
			const prefix = before && !before.endsWith('\n\n') ? '\n\n' : ''
			const suffix = after && !after.startsWith('\n\n') ? '\n\n' : ''
			const { end } = insertAtRange(
				prefix + videoMarkdown(url, videoDraft) + suffix,
				range,
				videoRecovery?.onInsert,
			)
			if (!videoRecovery) setVideoDraft(null)
			setMediaStatus('Video inserted.')
			closeVideoEditor({ start: end, end })
		} catch (error) {
			setMediaStatus('')
			setVideoError(
				error instanceof Error ? error.message : 'Video upload failed',
			)
		} finally {
			setIsUploading(false)
		}
	}

	function selectImage(image: PickedImage) {
		if (editorLocked) return
		const { end } = insertAtRange(
			imageMarkdown({
				url: image.url,
				altText: image.altText ?? image.title ?? 'image',
			}),
			getSelectionRange(),
		)
		focusAfterUpload({ start: end, end })
	}

	function insertLink() {
		if (editorLocked) return
		replaceSelection((selection) => {
			const label = selection || 'link text'
			const url = 'https://'
			return {
				text: `[${label}](${url})`,
				selectionStart: label.length + 3,
				selectionEnd: label.length + 3 + url.length,
			}
		})
	}

	function insertYoutube() {
		if (editorLocked) return
		const url = window.prompt('YouTube URL or video ID')
		if (!url) return
		insertBlock(`::youtube{url="${url.trim()}"}\n`)
	}

	function insertPreview() {
		if (editorLocked) return
		const url = window.prompt('Preview URL')
		if (!url) return
		insertBlock(`::preview{url="${url.trim()}"}\n`)
	}

	return (
		<TooltipProvider>
			<div className="overflow-hidden rounded-md bg-background">
				<fieldset
					disabled={editorLocked}
					className={cn(
						'flex min-w-0 flex-wrap items-center gap-1 border-b border-input bg-muted/30 p-2',
						editorLocked && 'opacity-60',
					)}
				>
					<div className="mr-2 inline-flex rounded-md border border-input bg-background p-0.5">
						<Button
							type="button"
							variant={mode === 'edit' ? 'secondary' : 'ghost'}
							size="sm"
							className="min-h-11 px-3"
							onClick={() => setMode('edit')}
						>
							Edit
						</Button>
						<Button
							type="button"
							variant={mode === 'preview' ? 'secondary' : 'ghost'}
							size="sm"
							className="min-h-11 px-3"
							onClick={() => setMode('preview')}
						>
							Preview
						</Button>
					</div>

					<ToolbarButton
						label="Heading"
						onClick={() => insertBlock('## __content__')}
					>
						H2
					</ToolbarButton>
					<ToolbarButton label="Bold" onClick={() => wrapSelection('**')}>
						B
					</ToolbarButton>
					<ToolbarButton label="Italic" onClick={() => wrapSelection('_')}>
						I
					</ToolbarButton>
					<ToolbarButton label="Inline code" onClick={() => wrapSelection('`')}>
						Code
					</ToolbarButton>
					<ToolbarButton label="Link" onClick={insertLink}>
						Link
					</ToolbarButton>
					<ToolbarButton
						label="Bulleted list"
						onClick={() => insertBlock('- __content__')}
					>
						List
					</ToolbarButton>
					<ToolbarButton
						label="Code block"
						onClick={() => insertBlock('```\n__content__\n```')}
					>
						Block
					</ToolbarButton>
					<ToolbarButton
						label="Table"
						onClick={() =>
							insertBlock(
								'| Column | Column |\n| --- | --- |\n| Value | Value |',
							)
						}
					>
						Table
					</ToolbarButton>
					<ToolbarButton label="YouTube" onClick={insertYoutube}>
						YT
					</ToolbarButton>
					<ToolbarButton label="Link preview" onClick={insertPreview}>
						Preview
					</ToolbarButton>

					<ImagePicker
						onSelect={selectImage}
						triggerLabel="Choose image"
						disabled={editorLocked}
					/>

					<input
						ref={fileInputRef}
						aria-label="Select images to upload"
						type="file"
						accept="image/*"
						multiple
						className="hidden"
						onChange={(event) => {
							queueImages(event.currentTarget.files)
							event.currentTarget.value = ''
						}}
					/>
					<Button
						ref={uploadButtonRef}
						type="button"
						variant="outline"
						size="sm"
						className="min-h-11"
						onClick={() => fileInputRef.current?.click()}
					>
						Upload images
					</Button>
					{videoUploadHandler ? (
						<Button
							ref={videoButtonRef}
							type="button"
							variant="outline"
							size="sm"
							className="min-h-11"
							aria-expanded={Boolean(videoDraft)}
							onClick={openVideoEditor}
						>
							Add video
						</Button>
					) : null}
				</fieldset>
				<p
					role="status"
					className={mediaStatus ? 'px-3 pt-2 text-sm' : 'sr-only'}
				>
					{mediaStatus}
				</p>
				{imageBatch ? (
					<section
						aria-labelledby={imageQueueId}
						className="space-y-3 border-b border-input p-3"
					>
						<h2
							id={imageQueueId}
							ref={imageQueueHeadingRef}
							tabIndex={-1}
							className="text-sm font-medium"
						>
							Image uploads
						</h2>
						{editingImageAltText ? (
							<p
								id={`${imageQueueId}-help`}
								className="text-sm text-muted-foreground"
							>
								Leave alt text blank for decorative images.
							</p>
						) : null}
						<ol className="space-y-3">
							{imageBatch.entries.map((entry, index) => {
								const id = `${imageQueueId}-${index}`
								const error =
									entry.result && 'error' in entry.result
										? entry.result.error
										: undefined
								return (
									<li key={id} className="space-y-1 text-sm">
										<p className="break-all font-medium">{entry.file.name}</p>
										{editingImageAltText ? (
											<>
												<Label htmlFor={id}>
													Alt text{' '}
													<span className="sr-only">for {entry.file.name}</span>
												</Label>
												<Input
													id={id}
													className="min-h-11"
													ref={index === 0 ? firstAltRef : undefined}
													aria-describedby={`${imageQueueId}-help`}
													value={entry.altText}
													onChange={(event) => {
														const altText = event.currentTarget.value
														const entries = imageBatch.entries.map(
															(item, itemIndex) =>
																itemIndex === index
																	? { ...item, altText }
																	: item,
														)
														setImageBatch({ ...imageBatch, entries })
													}}
												/>
											</>
										) : imageBatch.uploadingIndex === index ? (
											<p>Uploading…</p>
										) : error !== undefined ? (
											<>
												<p id={id} className="text-destructive">
													{error}
												</p>
												<Button
													type="button"
													size="sm"
													variant="outline"
													className="min-h-11"
													aria-label={`Retry ${entry.file.name}`}
													aria-describedby={id}
													disabled={isUploading}
													onClick={() => void uploadImages(index)}
												>
													Retry
												</Button>
											</>
										) : (
											<p>{entry.result ? 'Uploaded' : 'Queued'}</p>
										)}
									</li>
								)
							})}
						</ol>
						{isUploading ? null : (
							<div className="flex flex-wrap gap-2">
								{editingImageAltText ? (
									<Button
										type="button"
										size="sm"
										className="min-h-11"
										onClick={() => void uploadImages()}
									>
										Upload selected images
									</Button>
								) : null}
								<Button
									type="button"
									size="sm"
									variant="outline"
									className="min-h-11"
									onClick={() => {
										setMediaStatus(
											editingImageAltText ? '' : 'Failed uploads discarded.',
										)
										const range = imageBatch.range
										closeImageBatch(
											imageBatch.entries.some(
												({ result }) => result && 'url' in result,
											)
												? { start: range.end, end: range.end }
												: range,
										)
									}}
								>
									{editingImageAltText
										? 'Cancel image uploads'
										: 'Discard failed uploads'}
								</Button>
							</div>
						)}
					</section>
				) : null}
				{videoDraft && videoUploadHandler ? (
					<fieldset
						disabled={isUploading}
						aria-labelledby={videoEditorId}
						aria-describedby={`${videoEditorId}-recovery`}
						className="min-w-0 space-y-3 border-b border-input p-3"
					>
						<h2 id={videoEditorId} className="text-sm font-medium">
							Add video
						</h2>
						<p
							id={`${videoEditorId}-recovery`}
							className="text-sm text-muted-foreground"
						>
							{videoRecovery
								? 'Video text is included in draft recovery. After reopening the editor, select your upload file again.'
								: 'Insert the video before leaving or reloading to keep its title, description, and transcript in the post.'}
						</p>
						<div className="space-y-1">
							<Label htmlFor={`${videoEditorId}-file`}>Upload a video</Label>
							<Input
								ref={videoUploadInputRef}
								id={`${videoEditorId}-file`}
								type="file"
								accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
								className="h-auto min-h-11"
								aria-describedby={`${videoEditorId}-formats`}
								onChange={(event) => {
									const file = event.currentTarget.files?.[0]
									if (!file) return
									event.currentTarget.value = ''
									setVideoFile(file)
									setVideoError(null)
									setVideoDraft({
										...videoDraft,
										source: { fileName: file.name },
										title: videoDraft.title || imageAltFromFilename(file),
									})
								}}
							/>
							<p
								id={`${videoEditorId}-formats`}
								className="text-sm text-muted-foreground"
							>
								MP4, WebM, or QuickTime, up to 500 MB.
							</p>
						</div>
						<VideoPicker
							disabled={isUploading}
							onSelect={(video) => {
								setVideoFile(null)
								setVideoError(null)
								setVideoDraft({
									...videoDraft,
									source: {
										url: video.url,
										label: video.title || video.altText || 'Untitled video',
									},
									title: videoDraft.title || video.title || '',
									description: videoDraft.description || video.altText || '',
								})
								window.requestAnimationFrame(() =>
									videoTitleRef.current?.focus(),
								)
							}}
						/>
						{videoDraft.source ? (
							<p className="break-words text-sm">
								{missingVideoFile ? 'Select the file again: ' : 'Selected '}
								{'fileName' in videoDraft.source
									? videoDraft.source.fileName
									: videoDraft.source.label}
							</p>
						) : null}
						<div className="space-y-1">
							<Label htmlFor={`${videoEditorId}-title`}>Video title</Label>
							<Input
								ref={videoTitleRef}
								id={`${videoEditorId}-title`}
								className="min-h-11"
								value={videoDraft.title}
								onChange={(event) =>
									setVideoDraft({
										...videoDraft,
										title: event.currentTarget.value,
									})
								}
							/>
						</div>
						<div className="space-y-1">
							<Label htmlFor={`${videoEditorId}-description`}>
								Video description
							</Label>
							<Input
								id={`${videoEditorId}-description`}
								className="min-h-11"
								value={videoDraft.description}
								onChange={(event) =>
									setVideoDraft({
										...videoDraft,
										description: event.currentTarget.value,
									})
								}
							/>
						</div>
						<div className="space-y-1">
							<Label htmlFor={`${videoEditorId}-transcript`}>Transcript</Label>
							<Textarea
								id={`${videoEditorId}-transcript`}
								aria-describedby={`${videoEditorId}-transcript-help`}
								value={videoDraft.transcript}
								onChange={(event) =>
									setVideoDraft({
										...videoDraft,
										transcript: event.currentTarget.value,
									})
								}
							/>
							<p
								id={`${videoEditorId}-transcript-help`}
								className="text-sm text-muted-foreground"
							>
								Include speech, relevant sounds, and essential visual
								information. The transcript appears below the video.
							</p>
						</div>
						{videoError ? (
							<p role="alert" className="text-sm text-destructive">
								{videoError}
							</p>
						) : null}
						<div className="flex flex-wrap gap-2">
							<Button
								type="button"
								className="min-h-11"
								disabled={!libraryVideo && !selectedVideoFile}
								onClick={() => void insertVideo()}
							>
								{videoError
									? 'Retry upload'
									: selectedVideoFile || missingVideoFile
										? 'Upload and insert video'
										: 'Insert video'}
							</Button>
							<Button
								type="button"
								variant="outline"
								className="min-h-11"
								onClick={() => {
									setMediaStatus('')
									setVideoDraft(null)
									closeVideoEditor(videoDraft.range)
								}}
							>
								Cancel
							</Button>
						</div>
					</fieldset>
				) : null}

				{mode === 'edit' ? (
					<Textarea
						ref={textareaRef}
						id={textareaId}
						aria-label={textareaId ? undefined : 'Content'}
						value={markdown}
						onChange={(event) => onChange(event.currentTarget.value)}
						onDragOver={(event) => {
							if (!event.dataTransfer.types.includes('Files')) return
							event.preventDefault()
							event.dataTransfer.dropEffect = editorLocked ? 'none' : 'copy'
						}}
						onDrop={(event) => {
							if (!event.dataTransfer.files.length) return
							event.preventDefault()
							queueImages(transferredImages(event.dataTransfer))
						}}
						onPaste={(event) => {
							if (editorLocked) return
							const images = transferredImages(event.clipboardData)
							if (!images.length) return
							event.preventDefault()
							queueImages(images)
						}}
						className={cn(
							'min-h-[400px] resize-y rounded-none border-0 font-mono text-sm leading-6 focus-visible:ring-0 focus-visible:ring-offset-0',
							className,
						)}
						readOnly={editorLocked}
						spellCheck={false}
					/>
				) : (
					<div className={cn('min-h-[400px] bg-background p-4', className)}>
						{previewFetcher.state !== 'idle' ? (
							<p className="text-sm text-muted-foreground">
								Rendering preview...
							</p>
						) : previewError ? (
							<pre className="whitespace-pre-wrap rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
								{previewError}
							</pre>
						) : previewCode ? (
							<div className="jdg_typography max-w-none">
								<MDXPreview code={previewCode} />
							</div>
						) : (
							<p className="text-sm text-muted-foreground">No preview yet.</p>
						)}
					</div>
				)}
			</div>
		</TooltipProvider>
	)
}

function ToolbarButton({
	children,
	label,
	onClick,
}: {
	children: ReactNode
	label: string
	onClick: () => void
}) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<Button
					type="button"
					aria-label={label}
					variant="outline"
					size="sm"
					className="min-h-11 min-w-11 px-3"
					onClick={onClick}
				>
					{children}
				</Button>
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	)
}

function MDXPreview({ code }: { code: string }) {
	const Component = useMDXComponent(code)
	return <Component components={mdxComponents} />
}

type PreviewResponse =
	| { status: 'success'; code: string }
	| { status: 'error'; message: string }
