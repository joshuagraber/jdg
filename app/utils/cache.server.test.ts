import { expect, test, vi } from 'vitest'
import { updatePrimaryCacheValue } from '#app/routes/admin+/cache_.sqlite.server.ts'
import { cache } from './cache.server.ts'

vi.hoisted(() => vi.resetModules())

vi.mock('#app/routes/admin+/cache_.sqlite.server.ts', () => ({
	updatePrimaryCacheValue: vi.fn(),
}))
vi.mock('./litefs.server.ts', () => ({
	getInstanceInfo: async () => ({
		currentIsPrimary: false,
		primaryInstance: 'primary',
	}),
	getInstanceInfoSync: () => ({ currentIsPrimary: false }),
}))
vi.mock('../../server/cache/sqlite.ts', () => ({
	getCacheDbPath: () => ':memory:',
	openReadWrite: () => ({}),
}))

test.each(['set', 'delete'] as const)(
	'replica cache %s logs a rejected update without blocking',
	async (operation) => {
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
		let reject!: (error: Error) => void
		const pending = new Promise<Response>((_, rejectPromise) => {
			reject = rejectPromise
		})
		vi.mocked(updatePrimaryCacheValue).mockReturnValueOnce(pending)
		const entry = {
			value: 'value',
			metadata: { createdTime: Date.now(), ttl: 100 },
		}
		await (operation === 'set' ? cache.set('key', entry) : cache.delete('key'))
		expect(updatePrimaryCacheValue).toHaveBeenCalledWith({
			key: 'key',
			cacheValue: operation === 'set' ? entry : undefined,
		})
		const error = new TypeError('fetch failed')
		reject(error)
		await vi.waitFor(() =>
			expect(consoleError).toHaveBeenCalledWith(
				expect.stringContaining('on primary instance (primary)'),
				error,
			),
		)
	},
)
