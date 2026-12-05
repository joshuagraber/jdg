// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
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
