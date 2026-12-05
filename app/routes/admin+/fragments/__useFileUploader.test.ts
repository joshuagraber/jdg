import { afterEach, expect, test, vi } from 'vitest'
import { useFileUploader } from '../fragments+/__useFileUploader'

afterEach(() => vi.restoreAllMocks())

test('uploads with alt text and accepts a JSON string response', async () => {
	const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
		new Response(JSON.stringify('https://cdn.example.test/image.webp'), {
			status: 200,
			headers: { 'Content-Type': 'application/json' },
		}),
	)
	const upload = useFileUploader({ path: '/admin/fragments/images/create' })

	await expect(
		upload(new File(['image'], 'source.png'), 'A source image'),
	).resolves.toBe('https://cdn.example.test/image.webp')

	const body = fetchMock.mock.calls[0]?.[1]?.body
	expect(body).toBeInstanceOf(FormData)
	expect((body as FormData).get('altText')).toBe('A source image')
})

test('allows an explicit decorative empty alt text', async () => {
	vi.spyOn(globalThis, 'fetch').mockResolvedValue(
		new Response('/resources/post-images/image-id', { status: 200 }),
	)
	const upload = useFileUploader({ path: '/admin/fragments/images/create' })

	await expect(upload(new File(['image'], 'decorative.png'), '')).resolves.toBe(
		'/resources/post-images/image-id',
	)
})

test('retries use the same key for a file and metadata', async () => {
	const fetchMock = vi
		.spyOn(globalThis, 'fetch')
		.mockImplementation(async () => new Response('/resources/post-images/id'))
	const upload = useFileUploader({ path: '/admin/fragments/images/create' })
	const file = new File(['image'], 'source.png')
	await upload(file, 'Description')
	await upload(file, 'Description')
	await upload(file, 'Another description')
	const keys = fetchMock.mock.calls.map(
		([, options]) =>
			(options?.headers as Record<string, string>)['Idempotency-Key'],
	)
	expect(keys[0]).toBeTruthy()
	expect(keys[1]).toBe(keys[0])
	expect(keys[2]).not.toBe(keys[0])
})

test('surfaces upload errors and does not treat a login page as a URL', async () => {
	vi.spyOn(globalThis, 'fetch').mockResolvedValue(
		new Response(JSON.stringify({ error: 'Image is too large' }), {
			status: 413,
		}),
	)
	const upload = useFileUploader({ path: '/admin/fragments/images/create' })
	await expect(
		upload(new File(['image'], 'large.png'), 'Large image'),
	).rejects.toThrow('Image is too large')

	vi.restoreAllMocks()
	vi.spyOn(globalThis, 'fetch').mockResolvedValue(
		new Response('<!doctype html><title>Login</title>', { status: 200 }),
	)
	await expect(
		upload(new File(['image'], 'image.png'), 'Image'),
	).rejects.toThrow('Image upload returned an invalid response')
})
