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

test('records local directives and literal JSX previews without resolving them at compile time', async () => {
	const localUrl = '/fragments/es/preview-warm-mdx'
	const inlineUrl = '/fragments/preview-jsx-inline'
	const blockUrl = '/fragments/preview-jsx-block'
	const expressionUrl = '/fragments/preview-jsx-expression'
	const source = [
		`::preview{url="${localUrl}" title="Author override"}`,
		`A preview is <LinkPreview url="${inlineUrl}" /> here.`,
		`<LinkPreview url="${blockUrl}" />`,
		`<LinkPreview url={'${expressionUrl}'} />`,
		`::preview{url="${localUrl}"}`,
	].join('\n\n')

	for (const bundle of [await compileMDX(source), await compileMDX(source)]) {
		expect(new Set(bundle.previewUrls)).toEqual(
			new Set([localUrl, inlineUrl, blockUrl, expressionUrl]),
		)
		expect(bundle.previewUrls).toHaveLength(4)
		expect(bundle.code).toContain('Author override')
		expect(bundle.code).not.toContain('LinkPreviewStatic')
	}
	expect(getLinkPreviewForRequest).not.toHaveBeenCalled()
})
