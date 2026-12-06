// @vitest-environment jsdom
import { compile, evaluate } from '@mdx-js/mdx'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import * as runtime from 'react/jsx-runtime'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { afterEach, expect, test, vi } from 'vitest'
import {
	clearFragmentDrafts,
	draftRecoveryKey,
	useDraftRecovery,
} from '#app/routes/admin+/fragments+/__draft-recovery'
import { type CaptionedVideoUpload } from '#app/routes/admin+/fragments+/__useFileUploader'
import {
	escapeMarkdownImageAlt,
	escapeMarkdownImageUrl,
	escapeMdxVideoText,
	MDXEditorComponent,
} from './editor'

afterEach(() => vi.restoreAllMocks())

test('escapes image alt text that could break Markdown syntax', () => {
	expect(escapeMarkdownImageAlt('a [bracket] and \\ slash')).toBe(
		'a \\[bracket\\] and \\\\ slash',
	)
})

test('image alt text retains MDX and Markdown punctuation', async () => {
	const compiled = String(
		await compile(
			`![${escapeMarkdownImageAlt('set {a,b} *literally*')}](/image.png)`,
		),
	)
	expect(compiled).toContain('alt: "set {a,b} *literally*"')
})

test('image URLs containing parentheses remain intact in Markdown', async () => {
	const url = 'https://example.test/x).webp'
	const compiled = String(
		await compile(`![image](${escapeMarkdownImageUrl(url)})`),
	)
	expect(compiled).toContain('https://example.test/x%29.webp')
})

test('video descriptions containing braces compile as text, not expressions', async () => {
	const text = escapeMdxVideoText('{danger()}')
	const compiled = String(await compile(`<video>${text}</video>`))
	expect(compiled).toContain('children: "{danger()}"')
	expect(compiled).not.toContain('children: danger()')
})

const originalContent = 'Before\n\nReplace me\n\nAfter'
const captionsUrl = '/resources/post-video-captions/clip'

function captionText(text: string) {
	return `WEBVTT\n\n00:00:00.000 --> 00:00:02.000\n${text}\n`
}

function captionFile(
	text: string,
	name = 'clip.vtt',
	source = captionText(text),
) {
	return Object.assign(new File([source], name, { type: 'text/vtt' }), {
		arrayBuffer: async () => new TextEncoder().encode(source).buffer,
	})
}

function openEditor(
	imageUploadHandler: (file: File, altText: string) => Promise<string>,
	options?: {
		videoUploadHandler: (
			file: File,
			altText: string,
			title?: string,
			captions?: File,
			captionsLanguage?: string,
		) => Promise<string | CaptionedVideoUpload>
		loadMedia?: (request: Request) => unknown
	},
) {
	const onUploadingChange = vi.fn()
	function Editor() {
		const [markdown, setMarkdown] = useState(originalContent)
		return (
			<MDXEditorComponent
				markdown={markdown}
				onChange={setMarkdown}
				imageUploadHandler={imageUploadHandler}
				videoUploadHandler={options?.videoUploadHandler}
				onUploadingChange={onUploadingChange}
			/>
		)
	}
	render(
		<RouterProvider
			router={createMemoryRouter([
				{ path: '/', element: <Editor /> },
				{
					path: '/admin/fragments/media-picker',
					loader: ({ request }) => options?.loadMedia?.(request),
				},
			])}
		/>,
	)
	const content = screen.getByRole<HTMLTextAreaElement>('textbox', {
		name: 'Content',
	})
	content.setSelectionRange(8, 18)
	return { content, onUploadingChange }
}

test.each(['drop', 'paste'] as const)(
	'queues multiple images from %s and inserts them at the selected text in order',
	async (method) => {
		const success = vi.spyOn(toast, 'success').mockReturnValue(0)
		const first = new File(['first'], 'first.png', { type: 'image/png' })
		const second = new File(['second'], 'second.png', { type: 'image/png' })
		const text = new File(['text'], 'notes.txt', { type: 'text/plain' })
		const imageUploadHandler = vi.fn(async (file: File) => `/${file.name}`)
		const { content } = openEditor(imageUploadHandler)
		const transfer = { files: [first, text, second], types: ['Files'] }
		if (method === 'drop') {
			expect(fireEvent.dragOver(content, { dataTransfer: transfer })).toBe(
				false,
			)
			expect(fireEvent.drop(content, { dataTransfer: transfer })).toBe(false)
		} else {
			expect(fireEvent.paste(content, { clipboardData: transfer })).toBe(false)
		}

		expect(content).toHaveValue(originalContent)
		expect(imageUploadHandler).not.toHaveBeenCalled()
		await userEvent.click(
			screen.getByRole('button', { name: 'Upload selected images' }),
		)
		expect(imageUploadHandler.mock.calls).toEqual([
			[first, 'first'],
			[second, 'second'],
		])
		expect(content).toHaveValue(
			'Before\n\n![first](/first.png)\n\n![second](/second.png)\n\nAfter',
		)
		expect(success).toHaveBeenCalledExactlyOnceWith('2 images inserted.')
		expect(screen.getByRole('status')).toBeEmptyDOMElement()
	},
)

test('pastes plain text normally without opening the image queue', async () => {
	const { content } = openEditor(vi.fn())
	const user = userEvent.setup()
	content.focus()
	await user.paste('Pasted text')

	expect(content).toHaveValue('Before\n\nPasted text\n\nAfter')
	expect(
		screen.queryByRole('heading', { name: 'Image uploads' }),
	).not.toBeInTheDocument()
})

test('uploads later files after a failure and retries at the original position', async () => {
	const success = vi.spyOn(toast, 'success').mockReturnValue(0)
	const first = new File(['first'], 'first-image.png', { type: 'image/png' })
	const second = new File(['second'], 'second.png', { type: 'image/png' })
	let failFirstUpload: (error: Error) => void = () => {}
	const imageUploadHandler = vi
		.fn<(file: File, altText: string) => Promise<string>>()
		.mockImplementationOnce(
			() =>
				new Promise((_resolve, reject) => {
					failFirstUpload = reject
				}),
		)
		.mockResolvedValueOnce('/second.png')
		.mockResolvedValueOnce('/first.png')
	const { content, onUploadingChange } = openEditor(imageUploadHandler)
	const user = userEvent.setup()
	await user.upload(screen.getByLabelText('Select images to upload'), [
		first,
		second,
	])

	expect(content).toHaveAttribute('readonly')
	expect(screen.getByRole('button', { name: 'Bold' })).toBeDisabled()
	expect(onUploadingChange.mock.calls).toEqual([[true]])
	expect(
		screen.getByRole('textbox', { name: 'Alt text for first-image.png' }),
	).toHaveValue('first image')
	fireEvent.change(
		screen.getByRole('textbox', { name: 'Alt text for first-image.png' }),
		{
			target: { value: ' A custom description ' },
		},
	)
	fireEvent.change(
		screen.getByRole('textbox', { name: 'Alt text for second.png' }),
		{
			target: { value: '' },
		},
	)
	await user.click(
		screen.getByRole('button', { name: 'Upload selected images' }),
	)
	expect(screen.getByRole('status')).toHaveTextContent(
		'Uploading first-image.png.',
	)
	expect(success).not.toHaveBeenCalled()
	expect(screen.getByText('Queued')).toBeInTheDocument()
	failFirstUpload(new Error('Server did not accept the image'))

	const retry = await screen.findByRole('button', {
		name: 'Retry first-image.png',
	})
	expect(retry).toHaveAccessibleDescription('Server did not accept the image')
	expect(screen.getByRole('status')).toHaveTextContent(
		'One image upload failed.',
	)
	expect(success).toHaveBeenCalledExactlyOnceWith('Image inserted.')
	expect(content).toHaveValue('Before\n\n![](/second.png)\n\nAfter')
	expect(onUploadingChange.mock.calls).toEqual([[true]])
	await user.click(retry)

	await waitFor(() =>
		expect(content).toHaveValue(
			'Before\n\n![A custom description](/first.png)\n\n![](/second.png)\n\nAfter',
		),
	)
	expect(imageUploadHandler.mock.calls).toEqual([
		[first, 'A custom description'],
		[second, ''],
		[first, 'A custom description'],
	])
	expect(onUploadingChange.mock.calls).toEqual([[true], [false]])
	expect(success.mock.calls).toEqual([['Image inserted.'], ['Image inserted.']])
	expect(content).not.toHaveAttribute('readonly')
	await waitFor(() => expect(content).toHaveFocus())
	expect(content.selectionStart).toBe(content.value.indexOf('\n\nAfter'))
})

test('discards failed uploads explicitly and keeps images already inserted', async () => {
	let failSecondUpload: (error: Error) => void = () => {}
	const imageUploadHandler = vi
		.fn<(file: File, altText: string) => Promise<string>>()
		.mockResolvedValueOnce('/keep.png')
		.mockImplementationOnce(
			() =>
				new Promise((_resolve, reject) => {
					failSecondUpload = reject
				}),
		)
	const { content, onUploadingChange } = openEditor(imageUploadHandler)
	const user = userEvent.setup()
	await user.upload(screen.getByLabelText('Select images to upload'), [
		new File(['keep'], 'keep.png', { type: 'image/png' }),
		new File(['fail'], 'fail.png', { type: 'image/png' }),
	])
	await user.click(
		screen.getByRole('button', { name: 'Upload selected images' }),
	)
	expect(screen.getByRole('status')).toHaveTextContent('Uploading fail.png.')
	expect(content).toHaveValue('Before\n\n![keep](/keep.png)\n\nAfter')
	failSecondUpload(new Error('Upload timed out'))
	await user.click(
		await screen.findByRole('button', { name: 'Discard failed uploads' }),
	)

	expect(content).toHaveValue('Before\n\n![keep](/keep.png)\n\nAfter')
	expect(content).not.toHaveAttribute('readonly')
	expect(
		screen.queryByRole('button', { name: 'Retry fail.png' }),
	).not.toBeInTheDocument()
	expect(onUploadingChange.mock.calls).toEqual([[true], [false]])
})

test('lazily searches and pages through existing videos and inserts an editable transcript at the cursor', async () => {
	const videoUploadHandler = vi.fn()
	const loadMedia = vi.fn((request: Request) => {
		const params = new URL(request.url).searchParams
		const query = params.get('query') ?? ''
		const page = Number(params.get('page'))
		return {
			status: 'success',
			items:
				query === 'field' && page === 1
					? [
							{
								id: 'first',
								url: '/resources/post-videos/first',
								title: 'Field 1',
								altText: null,
							},
						]
					: [
							{
								id: 'clip',
								url: '/resources/post-videos/clip',
								title: 'Field 2',
								altText: 'A windy field',
								captionsUrl,
								captionsLanguage: 'es',
							},
						],
			pagination: { page, pageSize: 12, total: query ? 13 : 1 },
		}
	})
	const { content, onUploadingChange } = openEditor(vi.fn(), {
		videoUploadHandler,
		loadMedia,
	})
	const user = userEvent.setup()

	expect(loadMedia).not.toHaveBeenCalled()
	await user.click(screen.getByRole('button', { name: 'Add video' }))
	expect(loadMedia).not.toHaveBeenCalled()
	const fileInput = screen.getByLabelText<HTMLInputElement>('Upload a video')
	const file = new File(['upload'], 'upload.mp4', { type: 'video/mp4' })
	await user.upload(fileInput, file)
	expect(fileInput.files?.[0]).toBe(file)
	await user.click(screen.getByRole('button', { name: 'Choose from library' }))
	const search = await screen.findByRole('textbox', { name: 'Search videos' })
	expect(search).toHaveFocus()
	await screen.findByRole('button', { name: 'Field 2' })
	await user.type(search, 'field')
	await screen.findByRole('button', { name: 'Field 1' })
	await user.click(screen.getByRole('button', { name: 'Next' }))
	await user.click(await screen.findByRole('button', { name: 'Field 2' }))
	expect(fileInput.files).toHaveLength(0)
	expect(screen.getByText('Selected Field 2')).toBeInTheDocument()

	expect(
		loadMedia.mock.calls.map(([request]) => new URL(request.url).search),
	).toEqual([
		'?media=video&page=1',
		'?media=video&page=1&query=field',
		'?media=video&page=2&query=field',
	])
	expect(
		screen.getByRole('textbox', { name: 'Video description' }),
	).toHaveValue('A windy field')
	const fetchCaptions = vi
		.spyOn(globalThis, 'fetch')
		.mockResolvedValue(new Response(captionText('Sopla el viento.')))
	await user.click(
		screen.getByRole('button', { name: 'Use captions as transcript' }),
	)
	const transcriptInput = screen.getByRole('textbox', { name: 'Transcript' })
	await waitFor(() => expect(transcriptInput).toHaveValue('Sopla el viento.'))
	expect(fetchCaptions).toHaveBeenCalledExactlyOnceWith(captionsUrl, {
		signal: expect.any(AbortSignal),
	})
	const transcript = 'Wind blows.\n\nSpeaker: "{example()}" <hello>'
	fireEvent.change(transcriptInput, {
		target: { value: transcript },
	})
	await user.click(screen.getByRole('button', { name: 'Insert video' }))

	expect(content.value).toMatch(
		/^Before\n\n<figure>[\s\S]*<\/details>\n\nAfter$/,
	)
	expect(videoUploadHandler).not.toHaveBeenCalled()
	expect(onUploadingChange.mock.calls).toEqual([[true], [false]])
	await waitFor(() => expect(content).toHaveFocus())

	const { default: Post } = await evaluate(content.value, runtime)
	const { container } = render(<Post />)
	expect(container.querySelector('video')).toHaveAttribute(
		'src',
		'/resources/post-videos/clip',
	)
	expect(container.querySelector('video')).toHaveAttribute('controls')
	expect(container.querySelector('track')).toHaveAttribute('kind', 'captions')
	expect(container.querySelector('track')).toHaveAttribute('src', captionsUrl)
	expect(container.querySelector('track')).toHaveAttribute('srclang', 'es')
	expect(container.querySelector('track')).toHaveAttribute('label', 'Spanish')
	expect(container.querySelector('figcaption')?.textContent).toBe(
		'A windy field',
	)
	expect(container.querySelector('summary')?.textContent).toBe('Transcript')
	expect(container.querySelector('details div')?.textContent).toBe(transcript)
})

test('retries video upload with the selected file and transcript intact', async () => {
	const success = vi.spyOn(toast, 'success').mockReturnValue(0)
	const file = new File(['clip'], 'my-video.mp4', { type: 'video/mp4' })
	const videoUploadHandler = vi
		.fn()
		.mockRejectedValueOnce(new Error('Storage unavailable'))
		.mockResolvedValueOnce('/resources/post-videos/clip')
	const { content, onUploadingChange } = openEditor(vi.fn(), {
		videoUploadHandler,
	})
	const user = userEvent.setup()

	await user.click(screen.getByRole('button', { name: 'Add video' }))
	expect(
		screen.getByRole('group', { name: 'Add video' }),
	).toHaveAccessibleDescription(
		'Insert the video before leaving or reloading to keep its title, description, and transcript in the post.',
	)
	const fileInput = screen.getByLabelText<HTMLInputElement>('Upload a video')
	await user.upload(fileInput, file)
	expect(fileInput.files?.[0]).toBe(file)
	await user.type(
		screen.getByRole('textbox', { name: 'Transcript' }),
		'Thunder.',
	)
	await user.click(
		screen.getByRole('button', { name: 'Upload and insert video' }),
	)

	expect(await screen.findByRole('alert')).toHaveTextContent(
		'Storage unavailable',
	)
	expect(success).not.toHaveBeenCalled()
	expect(fileInput.files?.[0]).toBe(file)
	expect(content).toHaveValue(originalContent)
	expect(content).toHaveAttribute('readonly')
	expect(onUploadingChange.mock.calls).toEqual([[true]])
	expect(screen.getByRole('textbox', { name: 'Transcript' })).toHaveValue(
		'Thunder.',
	)
	await user.click(screen.getByRole('button', { name: 'Retry upload' }))

	await waitFor(() => expect(content.value).toContain('Thunder.'))
	expect(videoUploadHandler.mock.calls).toEqual([
		[file, '', 'my video'],
		[file, '', 'my video'],
	])
	expect(onUploadingChange.mock.calls).toEqual([[true], [false]])
	expect(success).toHaveBeenCalledExactlyOnceWith('Video inserted.')
	expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

test('validates captions and keeps generated transcript text paired with its video', async () => {
	const upload = vi.fn()
	openEditor(vi.fn(), { videoUploadHandler: upload })
	const user = userEvent.setup()
	await user.click(screen.getByRole('button', { name: 'Add video' }))
	const videoInput = screen.getByLabelText<HTMLInputElement>('Upload a video')
	const transcript = screen.getByRole('textbox', { name: 'Transcript' })
	await user.upload(
		videoInput,
		new File(['first'], 'clip.mp4', { type: 'video/mp4' }),
	)
	const captionsInput = screen.getByLabelText<HTMLInputElement>(
		'Caption file (optional)',
	)
	await user.upload(captionsInput, captionFile('First transcript.'))
	await waitFor(() => expect(transcript).toHaveValue('First transcript.'))

	await user.upload(
		videoInput,
		new File(['second'], 'clip.mp4', { type: 'video/mp4' }),
	)
	expect(captionsInput.files).toHaveLength(0)
	expect(transcript).toHaveValue('')
	await user.upload(captionsInput, captionFile('', 'invalid.vtt', 'invalid'))
	expect(await screen.findByRole('alert')).toHaveTextContent(/webvtt/i)
	expect(
		screen.getByRole('button', { name: 'Upload and insert video' }),
	).toBeDisabled()
	await user.upload(captionsInput, captionFile('Second transcript.'))
	await waitFor(() => expect(transcript).toHaveValue('Second transcript.'))

	await user.type(transcript, ' Confirmed by the author.')
	await user.upload(
		videoInput,
		new File(['third'], 'clip.mp4', { type: 'video/mp4' }),
	)
	expect(captionsInput.files).toHaveLength(0)
	expect(transcript).toHaveValue('Second transcript. Confirmed by the author.')
	expect(upload).not.toHaveBeenCalled()
})

test('recovers pending video text after reopening and asks for both files again', async () => {
	const scope = draftRecoveryKey('video-author', 'post', 'en')
	const upload = vi.fn().mockResolvedValue({
		url: '/resources/post-videos/clip',
		captionsUrl,
		captionsLanguage: 'fr-CA',
	})
	const file = new File(['clip'], 'field.mp4', { type: 'video/mp4' })
	const captions = captionFile('Le vent souffle.')
	const defaultValues = {
		title: '',
		slug: '',
		content: originalContent,
		description: '',
		previewTitle: '',
		previewDescription: '',
		previewImageId: '',
		publishAt: '',
	}
	function Editor() {
		const draft = useDraftRecovery(scope, defaultValues, 2)
		if (draft.loggedOut) return <p>Signed out</p>
		return (
			<MDXEditorComponent
				markdown={draft.values.content}
				onChange={(content) => draft.setField('content', content)}
				imageUploadHandler={vi.fn()}
				videoUploadHandler={upload}
				videoRecovery={{
					value: draft.pendingVideo,
					onChange: draft.setPendingVideo,
					onInsert: draft.insertPendingVideo,
				}}
			/>
		)
	}

	function open() {
		return render(
			<RouterProvider
				router={createMemoryRouter([{ path: '/', element: <Editor /> }])}
			/>,
		)
	}

	localStorage.clear()
	try {
		const user = userEvent.setup()
		const first = open()
		screen
			.getByRole<HTMLTextAreaElement>('textbox', { name: 'Content' })
			.setSelectionRange(8, 18)
		await user.click(screen.getByRole('button', { name: 'Add video' }))
		await user.upload(screen.getByLabelText('Upload a video'), file)
		await user.upload(
			screen.getByLabelText('Caption file (optional)'),
			captions,
		)
		const transcript = screen.getByRole('textbox', { name: 'Transcript' })
		await waitFor(() => expect(transcript).toHaveValue('Le vent souffle.'))
		const language = screen.getByRole('textbox', { name: 'Caption language' })
		expect(language).toHaveValue('en')
		fireEvent.change(language, { target: { value: 'French Canadian' } })
		expect(language).toBeInvalid()
		expect(
			screen.getByRole('button', { name: 'Upload and insert video' }),
		).toBeDisabled()
		fireEvent.change(language, { target: { value: 'fr-ca' } })
		const title = screen.getByRole('textbox', { name: 'Video title' })
		fireEvent.change(title, { target: { value: 'Wind in the field' } })
		await user.type(
			screen.getByRole('textbox', { name: 'Video description' }),
			'Branches bend.',
		)
		fireEvent.change(transcript, { target: { value: 'Wind blows.' } })
		first.unmount()

		const reopened = open()
		expect(
			await screen.findByText('Select the file again: field.mp4'),
		).toBeInTheDocument()
		const fileInput = screen.getByLabelText<HTMLInputElement>('Upload a video')
		expect(fileInput.files).toHaveLength(0)
		expect(fileInput).toHaveAccessibleDescription(
			'Select the file again: field.mp4 MP4, WebM, or QuickTime, up to 500 MB.',
		)
		expect(screen.getByRole('textbox', { name: 'Video title' })).toHaveValue(
			'Wind in the field',
		)
		expect(
			screen.getByRole('textbox', { name: 'Video description' }),
		).toHaveValue('Branches bend.')
		expect(screen.getByRole('textbox', { name: 'Transcript' })).toHaveValue(
			'Wind blows.',
		)
		expect(
			screen.getByRole('button', { name: 'Upload and insert video' }),
		).toBeDisabled()
		await user.upload(fileInput, file)
		expect(fileInput.files?.[0]).toBe(file)
		expect(fileInput).toHaveAccessibleDescription(
			'MP4, WebM, or QuickTime, up to 500 MB.',
		)
		const captionsInput = screen.getByLabelText<HTMLInputElement>(
			'Caption file (optional)',
		)
		expect(captionsInput.files).toHaveLength(0)
		expect(captionsInput).toHaveAccessibleDescription(
			/Select the caption file again: clip.vtt/,
		)
		expect(
			screen.getByRole('textbox', { name: 'Caption language' }),
		).toHaveValue('fr-ca')
		expect(
			screen.getByRole('button', { name: 'Upload and insert video' }),
		).toBeDisabled()
		await user.upload(captionsInput, captions)
		await user.click(
			screen.getByRole('button', { name: 'Upload and insert video' }),
		)
		await waitFor(() =>
			expect(
				screen.queryByRole('group', { name: 'Add video' }),
			).not.toBeInTheDocument(),
		)
		expect(upload).toHaveBeenCalledWith(
			file,
			'Branches bend.',
			'Wind in the field',
			captions,
			'fr-CA',
		)
		reopened.unmount()

		open()
		const content = screen.getByRole<HTMLTextAreaElement>('textbox', {
			name: 'Content',
		})
		expect(content.value).toMatch(
			/^Before\n\n<figure>[\s\S]*Wind blows\.[\s\S]*<\/details>\n\nAfter$/,
		)
		expect(
			screen.queryByRole('group', { name: 'Add video' }),
		).not.toBeInTheDocument()

		await user.click(screen.getByRole('button', { name: 'Add video' }))
		await user.type(
			screen.getByRole('textbox', { name: 'Transcript' }),
			'Private transcript.',
		)
		act(clearFragmentDrafts)
		expect(screen.getByText('Signed out')).toBeInTheDocument()
		expect(
			screen.queryByRole('textbox', { name: 'Transcript' }),
		).not.toBeInTheDocument()
		expect(Object.keys(localStorage)).toEqual(['fragment-draft-logout'])
	} finally {
		localStorage.clear()
	}
})
