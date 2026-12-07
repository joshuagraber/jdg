// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { LinkPreview } from './link-preview.tsx'

test.each([
	['/fragments/an-essay', '&v=2'],
	['https://example.com/essay?search=foo~%20bar', ''],
	['https://www.joshuadgraber.com/fragments/fr/un-essai', '&v=2'],
])('requests the current preview for %s', async (url, version) => {
	const fetchPreview = vi
		.spyOn(globalThis, 'fetch')
		.mockResolvedValue(Response.json({ url, title: 'Preview title' }))

	render(<LinkPreview url={url} />)
	await screen.findByText('Preview title')

	expect(fetchPreview).toHaveBeenCalledWith(
		`/resources/link-preview?url=${encodeURIComponent(url)}${version}`,
		expect.any(Object),
	)
})

test('displays provided preview text when the metadata request fails', async () => {
	vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'))
	const logError = vi.spyOn(console, 'error').mockImplementation(() => {})
	render(
		<LinkPreview
			url="https://example.com/offline"
			title="Título traducido"
			description="Descripción traducida"
		/>,
	)
	await waitFor(() => expect(logError).toHaveBeenCalled())
	expect(screen.getByText('Título traducido')).toBeInTheDocument()
	expect(screen.getByText('Descripción traducida')).toBeInTheDocument()
})

test('uses provided preview text when fetched metadata contains only a URL', async () => {
	const response = Response.json({ url: 'https://example.com/empty' })
	const parseResponse = vi.spyOn(response, 'json')
	vi.spyOn(globalThis, 'fetch').mockResolvedValue(response)
	render(
		<LinkPreview
			url="https://example.com/empty"
			title="Título traducido"
			description="Descripción traducida"
		/>,
	)
	await waitFor(() => expect(parseResponse).toHaveBeenCalled())
	expect(screen.getByText('Título traducido')).toBeInTheDocument()
	expect(screen.getByText('Descripción traducida')).toBeInTheDocument()
})
