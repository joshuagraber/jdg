// @vitest-environment jsdom
import { init } from '@sentry/browser'
import { expect, test, vi } from 'vitest'

vi.mock('@sentry/browser', () => ({ init: vi.fn() }))

test('only the matching map ID survives editor error sanitization', async () => {
	vi.stubGlobal('ENV', { MODE: 'production' })
	try {
		await import('./wheel-errors.ts')
		const beforeSend = vi.mocked(init).mock.calls[0]![0]!.beforeSend!
		const editor = location.origin + '/assets/wheel-island-test.js'
		const privateUrl = location.origin + '/assets/other.js?PRIVATE'
		const image = {
			type: 'sourcemap' as const,
			debug_id: '5fc1a739-bb64-492b-af9c-8a6af640ca44',
			code_file: editor,
		}
		const event = await beforeSend(
			{
				type: undefined,
				tags: { wheel_source: 'save' },
				exception: {
					values: [
						{
							value: 'PRIVATE',
							stacktrace: {
								frames: [{ filename: editor }, { filename: privateUrl }],
							},
						},
					],
				},
				debug_meta: {
					images: [
						{ ...image, code_file: privateUrl },
						{ ...image, debug_id: 'PRIVATE' },
						{ ...image, code_file: location.origin + '/assets/unrelated.js' },
						image,
					],
				},
			},
			{},
		)
		expect(event?.debug_meta?.images).toEqual([image])
		expect(JSON.stringify(event)).not.toContain('PRIVATE')
	} finally {
		vi.unstubAllGlobals()
	}
})
