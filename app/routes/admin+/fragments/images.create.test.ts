import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
	create: vi.fn(),
	findUnique: vi.fn(),
	deleteObject: vi.fn(),
	removeTemporary: vi.fn(),
	parseFormData: vi.fn(),
}))

vi.mock('@mjackson/file-storage/local', () => ({
	LocalFileStorage: class {
		remove = mocks.removeTemporary
	},
}))
vi.mock('@mjackson/form-data-parser', () => ({
	parseFormData: mocks.parseFormData,
}))
vi.mock('#app/utils/permissions.server.ts', () => ({
	requireUserWithRole: vi.fn(),
}))
vi.mock('#app/utils/db.server', () => ({
	prisma: {
		postImage: { create: mocks.create, findUnique: mocks.findUnique },
		$disconnect: vi.fn(),
	},
}))
vi.mock('#app/utils/image-processing.server.ts', () => ({
	getImageDimensions: vi.fn().mockResolvedValue({ width: 10, height: 10 }),
	processPostImage: vi.fn(),
}))
vi.mock('#app/utils/s3.server.ts', () => ({
	getSignedUploadUrl: vi
		.fn()
		.mockResolvedValue('https://storage.example/upload'),
	deleteObject: mocks.deleteObject,
	IMMUTABLE_CACHE_CONTROL: 'public',
}))

import { action } from '../fragments+/images.create'

beforeEach(() => {
	vi.clearAllMocks()
	vi.stubEnv('ASSET_BASE_URL', '')
	const form = new FormData()
	form.append('file', new File(['image'], 'image.webp', { type: 'image/webp' }))
	form.append('altText', 'An image')
	mocks.parseFormData.mockResolvedValue(form)
	mocks.deleteObject.mockResolvedValue(undefined)
})

afterEach(() => vi.unstubAllEnvs())

test.each(['', 'https://cdn.example.test'])(
	'returns an existing upload on retry with asset base %j',
	async (assetBase) => {
		vi.stubEnv('ASSET_BASE_URL', assetBase)
		mocks.findUnique.mockResolvedValueOnce({ s3Key: 'images/existing.webp' })
		const result = await action({
			request: new Request('http://localhost', {
				method: 'POST',
				headers: { 'Idempotency-Key': '4c5e995d-b2f8-4de7-bc6e-f8fc77288716' },
			}),
		} as never)
		const imageId = mocks.findUnique.mock.calls[0]?.[0].where.id
		expect(result).toBe(
			assetBase
				? `${assetBase}/images/existing.webp`
				: `/resources/post-images/${imageId}`,
		)
		expect(mocks.create).not.toHaveBeenCalled()
		expect(mocks.parseFormData).not.toHaveBeenCalled()
	},
)

test.each(['', 'https://cdn.example.test'])(
	'a concurrent retry keeps the winning object with asset base %j',
	async (assetBase) => {
		vi.stubEnv('ASSET_BASE_URL', assetBase)
		mocks.findUnique
			.mockResolvedValueOnce(null)
			.mockResolvedValueOnce({ s3Key: 'images/winner.webp' })
		mocks.create.mockRejectedValueOnce(new Error('unique constraint'))
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(new Response(null, { status: 200 })),
		)
		try {
			const result = await action({
				request: new Request('http://localhost', {
					method: 'POST',
					headers: {
						'Idempotency-Key': '4c5e995d-b2f8-4de7-bc6e-f8fc77288716',
					},
				}),
			} as never)
			const imageId = mocks.findUnique.mock.calls[0]?.[0].where.id
			expect(result).toBe(
				assetBase
					? `${assetBase}/images/winner.webp`
					: `/resources/post-images/${imageId}`,
			)
			expect(mocks.deleteObject).toHaveBeenCalledOnce()
			expect(mocks.deleteObject).toHaveBeenCalledWith(
				mocks.create.mock.calls[0]?.[0].data.s3Key,
			)
			expect(mocks.deleteObject.mock.calls[0]?.[0]).not.toBe(
				'images/winner.webp',
			)
		} finally {
			vi.unstubAllGlobals()
		}
	},
)

test('retains the object when the database committed but its response was lost', async () => {
	mocks.findUnique
		.mockResolvedValueOnce(null)
		.mockImplementationOnce(async () => ({
			s3Key: mocks.create.mock.calls[0]?.[0].data.s3Key,
		}))
	mocks.create.mockRejectedValueOnce(new Error('response lost'))
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValue(new Response(null, { status: 200 })),
	)
	try {
		const result = await action({
			request: new Request('http://localhost', {
				method: 'POST',
				headers: { 'Idempotency-Key': '4c5e995d-b2f8-4de7-bc6e-f8fc77288716' },
			}),
		} as never)
		expect(typeof result).toBe('string')
		expect(mocks.deleteObject).not.toHaveBeenCalled()
	} finally {
		vi.unstubAllGlobals()
	}
})

test('a failed storage upload does not create an image record', async () => {
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValue(new Response(null, { status: 500 })),
	)
	try {
		const result = await action({
			request: new Request('http://localhost', { method: 'POST' }),
		} as never)
		expect(result).toMatchObject({ init: { status: 500 } })
		expect(mocks.create).not.toHaveBeenCalled()
	} finally {
		vi.unstubAllGlobals()
	}
})

test('a database failure after upload attempts to remove the object', async () => {
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValue(new Response(null, { status: 200 })),
	)
	mocks.create.mockRejectedValue(new Error('database unavailable'))
	try {
		await action({
			request: new Request('http://localhost', { method: 'POST' }),
		} as never)
		expect(mocks.deleteObject).toHaveBeenCalledOnce()
	} finally {
		vi.unstubAllGlobals()
	}
})
