// @vitest-environment jsdom
import { expect, test, vi } from 'vitest'
import { saveSession } from './save-session.ts'

test('the editors share the encoded keepalive budget and release it after a failed save', async () => {
	const offline = new Error('offline')
	const log = vi.spyOn(console, 'error').mockImplementation(() => {})
	const post = vi
		.spyOn(globalThis, 'fetch')
		.mockRejectedValueOnce(offline)
		.mockImplementation(async () => Response.json({ ok: true }))

	const poem = new URLSearchParams({ text: '界'.repeat(7200) })
	const table = new URLSearchParams({ table: 'a'.repeat(1000) })
	const oversized = new URLSearchParams({ text: '界'.repeat(8000) })
	await Promise.all([
		saveSession('wheel-poem', poem),
		saveSession('mathews-algorithm', table),
	])
	await saveSession('mathews-algorithm', table)
	await saveSession('wheel-poem', oversized)

	expect(log).toHaveBeenCalledExactlyOnceWith(offline)
	expect(post.mock.calls.map(([, init]) => init?.keepalive)).toEqual([
		true,
		false,
		true,
		false,
	])
	expect(post.mock.calls[3]?.[1]?.body).toBe(oversized)
})
