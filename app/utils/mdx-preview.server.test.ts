import { beforeEach, expect, test, vi } from 'vitest'
import { getLinkPreviewForRequest } from './link-preview.server.ts'
import { compileMDX } from './mdx.server.ts'

vi.mock('./link-preview.server.ts', () => ({
	getLinkPreviewForRequest: vi.fn(),
}))

beforeEach(() => {
	vi.mocked(getLinkPreviewForRequest).mockReset()
})

test.each(['cache miss', 'error'])(
	'keeps preview overrides on %s',
	async (failure) => {
		if (failure === 'error') {
			vi.mocked(getLinkPreviewForRequest).mockRejectedValue(
				new Error('offline'),
			)
		} else {
			vi.mocked(getLinkPreviewForRequest).mockResolvedValue({
				data: null,
			} as never)
		}
		const { code } = await compileMDX(
			`::preview{url="https://example.com/${failure.replace(' ', '-')}" title="Título traducido" description="Descripción traducida" image="https://example.com/image.jpg"}`,
		)
		expect(code).toContain('LinkPreview')
		expect(code).toContain('Título traducido')
		expect(code).toContain('Descripción traducida')
		expect(code).toContain('https://example.com/image.jpg')
	},
)
