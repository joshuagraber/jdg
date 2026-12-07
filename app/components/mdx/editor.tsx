import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useFetcher } from 'react-router'
import { toast } from 'sonner'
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
import { i18n } from '#app/i18n/index.ts'
import {
	ImagePicker,
	type PickedImage,
	type PickedVideo,
	VideoPicker,
} from '#app/routes/admin+/fragments+/__media-picker.tsx'
import { type CaptionedVideoUpload } from '#app/routes/admin+/fragments+/__useFileUploader.ts'
import { cn } from '#app/utils/misc.tsx'
import { readWebVtt, webVttToTranscript } from '#app/utils/webvtt.ts'

type MDXEditorProps = {
	markdown: string
	onChange: (value: string) => void
	textareaId?: string
	contentLanguage?: string
	contentDirection?: 'ltr' | 'rtl'
	className?: string
	diffSource?: string
	imageUploadHandler: (file: File, altText: string) => Promise<string>
	videoUploadHandler?: (
		file: File,
		altText: string,
		title?: string,
		captions?: File,
		captionsLanguage?: string,
	) => Promise<string | CaptionedVideoUpload>
	videoLanguage?: string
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

type VideoCaptions = { url: string; language: string }

export type PendingVideo = {
	range: SelectionRange
	source:
		| { fileName: string }
		| { url: string; label: string; captions?: VideoCaptions }
		| null
	captionFileName?: string
	captionLanguage?: string
	transcriptFromCaptions?: boolean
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

const languageNames = new Intl.DisplayNames('en', { type: 'language' })

function canonicalLanguage(value: string) {
	try {
		return Intl.getCanonicalLocales(value.trim().replaceAll('_', '-'))[0]
	} catch {
		return undefined
	}
}

function videoMarkdown(
	url: string,
	{
		title,
		description,
		transcript,
		transcriptFromCaptions,
		captionLanguage,
	}: PendingVideo,
	captions?: VideoCaptions,
) {
	const caption = description.trim()
	const text = transcript.trim()
	const video = `<video controls playsInline src="${escapeMdxVideoText(url)}" title="${escapeMdxVideoText(title.trim())}" className="h-auto w-full"`
	const language = captions && canonicalLanguage(captions.language)
	const transcriptLanguage =
		transcriptFromCaptions &&
		(language ?? canonicalLanguage(captionLanguage ?? ''))
	const transcriptLanguageAttr = transcriptLanguage
		? ` lang="${escapeMdxVideoText(transcriptLanguage)}" dir="auto"`
		: ''
	const track =
		captions && language
			? `>\n    <track kind="captions" src="${escapeMdxVideoText(captions.url)}" srcLang="${escapeMdxVideoText(language)}" label="${escapeMdxVideoText(languageNames.of(language) ?? language)}" />\n  </video>`
			: ' />'
	const figcaption = caption
		? `
  <figcaption>{${JSON.stringify(caption)}}</figcaption>`
		: ''
	const transcriptBlock = text
		? `
<details>
  <summary>Transcript</summary>
  <div className="whitespace-pre-wrap"${transcriptLanguageAttr}>{${JSON.stringify(text)}}</div>
</details>`
		: ''
	return `<figure>
  ${video}${track}${figcaption}
</figure>${transcriptBlock}`
}

export function MDXEditorComponent({
	markdown,
	onChange,
	textareaId,
	contentLanguage,
	contentDirection,
	className,
	imageUploadHandler,
	videoUploadHandler,
	videoLanguage = 'en',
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
	const captionInputRef = useRef<HTMLInputElement>(null)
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
	const [captionFile, setCaptionFile] = useState<File | null>(null)
	const [captionError, setCaptionError] = useState<string | null>(null)
	const [readingCaptions, setReadingCaptions] = useState(false)
	const videoDraft = videoRecovery ? videoRecovery.value : localVideoDraft
	const setVideoDraft = videoRecovery?.onChange ?? setLocalVideoDraft
	const videoOpen = videoDraft !== null
	const wasVideoOpen = useRef(false)
	const [previewCode, setPreviewCode] = useState<string | null>(null)
	const [previewError, setPreviewError] = useState<string | null>(null)
	const editorLocked = isUploading || imageBatch !== null || videoOpen
	const libraryVideo =
		videoDraft?.source && 'url' in videoDraft.source ? videoDraft.source : null
	const libraryCaptions = libraryVideo?.captions
	const pendingVideoFile =
		videoDraft?.source && 'fileName' in videoDraft.source
			? videoDraft.source
			: null
	const selectedVideoFile =
		pendingVideoFile?.fileName === videoFile?.name ? videoFile : null
	const missingVideoFile = selectedVideoFile ? null : pendingVideoFile
	const missingCaptionFile =
		videoDraft?.captionFileName &&
		videoDraft.captionFileName !== captionFile?.name
			? videoDraft.captionFileName
			: null
	const captionLanguage = videoDraft?.captionLanguage ?? videoLanguage
	const trackLanguage = canonicalLanguage(captionLanguage)
	const captionLanguageError =
		captionFile && !trackLanguage
			? i18n._(
					'Enter a valid caption language code, such as {first} or {second}.',
					{ first: 'en', second: 'fr-CA' },
				)
			: null
	const canInsertVideo = Boolean(
		(libraryVideo || selectedVideoFile) &&
			!missingCaptionFile &&
			!captionLanguageError &&
			!(captionFile && captionError),
	)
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
		let inserted = 0
		setIsUploading(true)
		for (const [index, entry] of entries.entries()) {
			if (retryIndex === undefined ? entry.result : index !== retryIndex)
				continue
			setImageBatch({
				...imageBatch,
				entries: [...entries],
				uploadingIndex: index,
			})
			setMediaStatus(
				i18n._('Uploading {fileName}.', { fileName: entry.file.name }),
			)
			const altText = entry.altText.trim()
			try {
				const url = await imageUploadHandler(entry.file, altText)
				entries[index] = { ...entry, altText, result: { url } }
			} catch (error) {
				const message =
					error instanceof Error ? error.message : i18n._('Image upload failed')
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
			inserted += 1
		}

		setIsUploading(false)
		if (inserted) {
			toast.success(
				i18n._(
					'{inserted, plural, one {Image inserted.} other {{inserted} images inserted.}}',
					{ inserted },
				),
			)
		}
		const failed = entries.filter(
			({ result }) => result && 'error' in result,
		).length
		if (failed === 0) {
			setMediaStatus('')
			closeImageBatch({ start: range.end, end: range.end })
		} else {
			setImageBatch({ entries, range })
			setMediaStatus(
				i18n._(
					'{failed, plural, one {One image upload failed.} other {{failed} image uploads failed.}}',
					{ failed },
				),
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
		clearCaptionFile()
		if (textareaRef.current) {
			focusAfterUpload(range)
		} else {
			window.requestAnimationFrame(() => videoButtonRef.current?.focus())
		}
	}

	function clearCaptionFile() {
		if (captionInputRef.current) captionInputRef.current.value = ''
		setCaptionFile(null)
		setCaptionError(null)
	}

	async function readCaptionTranscript(source: File | VideoCaptions) {
		if (!videoDraft || readingCaptions) return
		const file = source instanceof File ? source : null
		if (file) {
			setCaptionFile(file)
			setVideoDraft({
				...videoDraft,
				captionFileName: file.name,
				captionLanguage,
			})
		}
		setReadingCaptions(true)
		setCaptionError(null)
		setMediaStatus(i18n._('Reading captions…'))
		try {
			let text: string
			if (source instanceof File) {
				text = await readWebVtt(source)
			} else {
				const response = await fetch(source.url, {
					signal: AbortSignal.timeout(10_000),
				})
				if (!response.ok)
					throw new Error(i18n._('Unable to load the video captions.'))
				text = await response.text()
			}
			const transcript = webVttToTranscript(text)
			const useTranscript =
				!file ||
				!videoDraft.transcript.trim() ||
				videoDraft.transcriptFromCaptions
			setVideoDraft({
				...videoDraft,
				captionFileName: file?.name,
				captionLanguage: file ? captionLanguage : undefined,
				transcript: useTranscript ? transcript : videoDraft.transcript,
				transcriptFromCaptions: Boolean(useTranscript),
			})
		} catch (error) {
			setCaptionError(
				error instanceof Error
					? error.message
					: i18n._('Unable to read captions.'),
			)
		} finally {
			setMediaStatus('')
			setReadingCaptions(false)
		}
	}

	function selectLibraryVideo(video: PickedVideo) {
		if (!videoDraft) return
		if (videoUploadInputRef.current) videoUploadInputRef.current.value = ''
		setVideoFile(null)
		setVideoError(null)
		clearCaptionFile()
		const keepTranscript =
			libraryVideo?.url === video.url || !videoDraft.transcriptFromCaptions
		setVideoDraft({
			...videoDraft,
			captionFileName: undefined,
			captionLanguage: undefined,
			source: {
				url: video.url,
				label: video.title || video.altText || '',
				captions:
					video.captionsUrl && video.captionsLanguage
						? { url: video.captionsUrl, language: video.captionsLanguage }
						: undefined,
			},
			title: videoDraft.title || video.title || '',
			description: videoDraft.description || video.altText || '',
			transcript: keepTranscript ? videoDraft.transcript : '',
			transcriptFromCaptions:
				keepTranscript && videoDraft.transcriptFromCaptions,
		})
		window.requestAnimationFrame(() => videoTitleRef.current?.focus())
	}

	async function insertVideo() {
		if (!videoDraft || isUploading || readingCaptions || !canInsertVideo) return
		const { range } = videoDraft
		setVideoError(null)
		try {
			let url = libraryVideo?.url
			let captions = libraryVideo?.captions
			if (selectedVideoFile && videoUploadHandler) {
				setIsUploading(true)
				setMediaStatus(
					i18n._('Uploading {fileName}.', { fileName: selectedVideoFile.name }),
				)
				const description = videoDraft.description.trim()
				const title = videoDraft.title.trim()
				const result = captionFile
					? await videoUploadHandler(
							selectedVideoFile,
							description,
							title,
							captionFile,
							trackLanguage,
						)
					: await videoUploadHandler(selectedVideoFile, description, title)
				if (typeof result === 'string') {
					url = result
				} else {
					url = result.url
					captions = {
						url: result.captionsUrl,
						language: result.captionsLanguage,
					}
				}
			}
			if (!url) return
			const before = markdownRef.current.slice(0, range.start)
			const after = markdownRef.current.slice(range.end)
			const prefix = before && !before.endsWith('\n\n') ? '\n\n' : ''
			const suffix = after && !after.startsWith('\n\n') ? '\n\n' : ''
			const { end } = insertAtRange(
				prefix + videoMarkdown(url, videoDraft, captions) + suffix,
				range,
				videoRecovery?.onInsert,
			)
			if (!videoRecovery) setVideoDraft(null)
			setMediaStatus('')
			toast.success(i18n._('Video inserted.'))
			closeVideoEditor({ start: end, end })
		} catch (error) {
			setMediaStatus('')
			setVideoError(
				error instanceof Error ? error.message : i18n._('Video upload failed'),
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
		toast.success(i18n._('Image inserted.'))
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
		const url = window.prompt(i18n._('YouTube URL or video ID'))
		if (!url) return
		insertBlock(`::youtube{url="${url.trim()}"}\n`)
	}

	function insertPreview() {
		if (editorLocked) return
		const url = window.prompt(i18n._('Preview URL'))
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
							{i18n._('Edit')}
						</Button>
						<Button
							type="button"
							variant={mode === 'preview' ? 'secondary' : 'ghost'}
							size="sm"
							className="min-h-11 px-3"
							onClick={() => setMode('preview')}
						>
							{i18n._('Preview')}
						</Button>
					</div>

					<ToolbarButton
						label={i18n._('Heading')}
						onClick={() => insertBlock('## __content__')}
					>
						{i18n._('H2')}
					</ToolbarButton>
					<ToolbarButton
						label={i18n._('Bold')}
						onClick={() => wrapSelection('**')}
					>
						{i18n._('B')}
					</ToolbarButton>
					<ToolbarButton
						label={i18n._('Italic')}
						onClick={() => wrapSelection('_')}
					>
						{i18n._('I')}
					</ToolbarButton>
					<ToolbarButton
						label={i18n._('Inline code')}
						onClick={() => wrapSelection('`')}
					>
						{i18n._('Code')}
					</ToolbarButton>
					<ToolbarButton label={i18n._('Link')} onClick={insertLink}>
						{i18n._('Link')}
					</ToolbarButton>
					<ToolbarButton
						label={i18n._('Bulleted list')}
						onClick={() => insertBlock('- __content__')}
					>
						{i18n._('List')}
					</ToolbarButton>
					<ToolbarButton
						label={i18n._('Code block')}
						onClick={() => insertBlock('```\n__content__\n```')}
					>
						{i18n._('Block')}
					</ToolbarButton>
					<ToolbarButton
						label={i18n._('Table')}
						onClick={() =>
							insertBlock(
								'| Column | Column |\n| --- | --- |\n| Value | Value |',
							)
						}
					>
						{i18n._('Table')}
					</ToolbarButton>
					<ToolbarButton label={'YouTube'} onClick={insertYoutube}>
						YT
					</ToolbarButton>
					<ToolbarButton label={i18n._('Link preview')} onClick={insertPreview}>
						{i18n._('Preview')}
					</ToolbarButton>

					<ImagePicker
						onSelect={selectImage}
						triggerLabel={i18n._('Choose image')}
						disabled={editorLocked}
					/>

					<input
						ref={fileInputRef}
						aria-label={i18n._('Select images to upload')}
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
						{i18n._('Upload images')}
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
							{i18n._('Add video')}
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
							{i18n._('Image uploads')}
						</h2>
						{editingImageAltText ? (
							<p
								id={`${imageQueueId}-help`}
								className="text-sm text-muted-foreground"
							>
								{i18n._('Leave alt text blank for decorative images.')}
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
												<Label htmlFor={id}>{i18n._('Alt text')}</Label>
												<Input
													id={id}
													className="min-h-11"
													ref={index === 0 ? firstAltRef : undefined}
													aria-label={i18n._('Alt text for {fileName}', {
														fileName: entry.file.name,
													})}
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
											<p>{i18n._('Uploading…')}</p>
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
													aria-label={i18n._('Retry {fileName}', {
														fileName: entry.file.name,
													})}
													aria-describedby={id}
													disabled={isUploading}
													onClick={() => void uploadImages(index)}
												>
													{i18n._('Retry')}
												</Button>
											</>
										) : (
											<p>
												{entry.result ? i18n._('Uploaded') : i18n._('Queued')}
											</p>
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
										{i18n._('Upload selected images')}
									</Button>
								) : null}
								<Button
									type="button"
									size="sm"
									variant="outline"
									className="min-h-11"
									onClick={() => {
										setMediaStatus(
											editingImageAltText
												? ''
												: i18n._('Failed uploads discarded.'),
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
										? i18n._('Cancel image uploads')
										: i18n._('Discard failed uploads')}
								</Button>
							</div>
						)}
					</section>
				) : null}
				{videoDraft && videoUploadHandler ? (
					<fieldset
						disabled={isUploading || readingCaptions}
						aria-labelledby={videoEditorId}
						aria-describedby={`${videoEditorId}-recovery`}
						className="min-w-0 space-y-3 border-b border-input p-3"
					>
						<h2 id={videoEditorId} className="text-sm font-medium">
							{i18n._('Add video')}
						</h2>
						<p
							id={`${videoEditorId}-recovery`}
							className="text-sm text-muted-foreground"
						>
							{videoRecovery
								? i18n._(
										'Video text is included in draft recovery. After reopening the editor, select your video and caption files again.',
									)
								: i18n._(
										'Insert the video before leaving or reloading to keep its title, description, and transcript in the post.',
									)}
						</p>
						<div className="space-y-1">
							<Label htmlFor={`${videoEditorId}-file`}>
								{i18n._('Upload a video')}
							</Label>
							<Input
								ref={videoUploadInputRef}
								id={`${videoEditorId}-file`}
								type="file"
								accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
								className="h-auto min-h-11"
								aria-describedby={
									missingVideoFile
										? `${videoEditorId}-missing-file ${videoEditorId}-formats`
										: `${videoEditorId}-formats`
								}
								onChange={(event) => {
									const file = event.currentTarget.files?.[0]
									if (!file && !selectedVideoFile) return
									const keepCaptions = Boolean(
										file &&
											(selectedVideoFile
												? file === selectedVideoFile
												: file.name === missingVideoFile?.fileName),
									)
									if (!keepCaptions) clearCaptionFile()
									setVideoFile(file ?? null)
									setVideoError(null)
									setVideoDraft({
										...videoDraft,
										source: file ? { fileName: file.name } : null,
										captionFileName: keepCaptions
											? videoDraft.captionFileName
											: undefined,
										captionLanguage: keepCaptions
											? videoDraft.captionLanguage
											: undefined,
										transcript:
											!keepCaptions && videoDraft.transcriptFromCaptions
												? ''
												: videoDraft.transcript,
										transcriptFromCaptions:
											keepCaptions && videoDraft.transcriptFromCaptions,
										title:
											videoDraft.title ||
											(file ? imageAltFromFilename(file) : ''),
									})
								}}
							/>
							<p
								id={`${videoEditorId}-formats`}
								className="text-sm text-muted-foreground"
							>
								{i18n._('MP4, WebM, or QuickTime, up to 500 MB.')}
							</p>
							{missingVideoFile ? (
								<p
									id={`${videoEditorId}-missing-file`}
									className="break-words text-sm"
								>
									{i18n._('Select the file again: {fileName}', {
										fileName: missingVideoFile.fileName,
									})}
								</p>
							) : null}
						</div>
						<VideoPicker
							disabled={isUploading || readingCaptions}
							onSelect={selectLibraryVideo}
						/>
						{libraryVideo ? (
							<p className="break-words text-sm">
								{i18n._('Selected {label}', {
									label: libraryVideo.label || i18n._('Untitled video'),
								})}
							</p>
						) : null}
						{pendingVideoFile ? (
							<div className="space-y-1">
								<Label htmlFor={`${videoEditorId}-captions`}>
									{i18n._('Caption file (optional)')}
								</Label>
								<Input
									ref={captionInputRef}
									id={`${videoEditorId}-captions`}
									type="file"
									accept=".vtt,text/vtt"
									className="h-auto min-h-11"
									aria-invalid={Boolean(captionError)}
									aria-describedby={cn(
										`${videoEditorId}-caption-help`,
										missingCaptionFile && `${videoEditorId}-missing-caption`,
										captionError && `${videoEditorId}-caption-error`,
									)}
									onChange={(event) => {
										const file = event.currentTarget.files?.[0]
										setVideoError(null)
										if (file) {
											void readCaptionTranscript(file)
										} else if (captionFile) {
											clearCaptionFile()
											setVideoDraft({
												...videoDraft,
												captionFileName: undefined,
											})
										}
									}}
								/>
								<p
									id={`${videoEditorId}-caption-help`}
									className="text-sm text-muted-foreground"
								>
									{i18n._(
										'Add a WebVTT (.vtt) file up to 256 KB. If the transcript is empty, the captions create a draft transcript. Review and edit it before inserting the video.',
									)}
								</p>
								{missingCaptionFile ? (
									<p
										id={`${videoEditorId}-missing-caption`}
										className="break-words text-sm"
									>
										{i18n._('Select the caption file again: {fileName}', {
											fileName: missingCaptionFile,
										})}
									</p>
								) : null}
								{videoDraft.captionFileName || captionFile ? (
									<>
										<Label htmlFor={`${videoEditorId}-caption-language`}>
											{i18n._('Caption language')}
										</Label>
										<Input
											id={`${videoEditorId}-caption-language`}
											className="min-h-11"
											autoCapitalize="none"
											spellCheck={false}
											value={captionLanguage}
											aria-invalid={Boolean(captionLanguageError)}
											aria-describedby={`${videoEditorId}-caption-language-help`}
											onChange={(event) => {
												setVideoError(null)
												setVideoDraft({
													...videoDraft,
													captionLanguage: event.currentTarget.value,
												})
											}}
										/>
										<p
											id={`${videoEditorId}-caption-language-help`}
											className={
												captionLanguageError
													? 'text-sm text-destructive'
													: 'text-sm text-muted-foreground'
											}
										>
											{captionLanguageError ??
												i18n._(
													'Enter the language of the caption text as a code, such as en or fr-CA.',
												)}
										</p>
										<Button
											type="button"
											variant="outline"
											className="min-h-11"
											onClick={() => {
												clearCaptionFile()
												setVideoError(null)
												setVideoDraft({
													...videoDraft,
													captionFileName: undefined,
												})
												captionInputRef.current?.focus()
											}}
										>
											{i18n._('Remove caption file')}
										</Button>
									</>
								) : null}
							</div>
						) : null}
						<div className="space-y-1">
							<Label htmlFor={`${videoEditorId}-title`}>
								{i18n._('Video title')}
							</Label>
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
								{i18n._('Video description')}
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
							<Label htmlFor={`${videoEditorId}-transcript`}>
								{i18n._('Transcript')}
							</Label>
							<Textarea
								id={`${videoEditorId}-transcript`}
								aria-describedby={`${videoEditorId}-transcript-help`}
								value={videoDraft.transcript}
								onChange={(event) =>
									setVideoDraft({
										...videoDraft,
										transcript: event.currentTarget.value,
										transcriptFromCaptions: false,
									})
								}
							/>
							<p
								id={`${videoEditorId}-transcript-help`}
								className="text-sm text-muted-foreground"
							>
								{i18n._(
									'Include speech, relevant sounds, and essential visual information. The transcript appears below the video.',
								)}
							</p>
							{libraryCaptions ? (
								<Button
									type="button"
									variant="outline"
									className="min-h-11"
									onClick={() => void readCaptionTranscript(libraryCaptions)}
								>
									{videoDraft.transcript.trim()
										? i18n._('Replace transcript with captions')
										: i18n._('Use captions as transcript')}
								</Button>
							) : null}
						</div>
						{captionError ? (
							<p
								id={`${videoEditorId}-caption-error`}
								role="alert"
								className="text-sm text-destructive"
							>
								{captionError}
							</p>
						) : null}
						{videoError ? (
							<p role="alert" className="text-sm text-destructive">
								{videoError}
							</p>
						) : null}
						<div className="flex flex-wrap gap-2">
							<Button
								type="button"
								className="min-h-11"
								disabled={!canInsertVideo}
								onClick={() => void insertVideo()}
							>
								{videoError
									? i18n._('Retry upload')
									: selectedVideoFile || missingVideoFile
										? i18n._('Upload and insert video')
										: i18n._('Insert video')}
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
								{i18n._('Cancel')}
							</Button>
						</div>
					</fieldset>
				) : null}

				{mode === 'edit' ? (
					<Textarea
						ref={textareaRef}
						id={textareaId}
						lang={contentLanguage}
						dir={contentDirection}
						aria-label={textareaId ? undefined : i18n._('Content')}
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
								{i18n._('Rendering preview...')}
							</p>
						) : previewError ? (
							<pre className="whitespace-pre-wrap rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
								{previewError}
							</pre>
						) : previewCode ? (
							<div
								className="jdg_typography max-w-none"
								lang={contentLanguage}
								dir={contentDirection}
							>
								<MDXPreview code={previewCode} />
							</div>
						) : (
							<p className="text-sm text-muted-foreground">
								{i18n._('No preview yet.')}
							</p>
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
