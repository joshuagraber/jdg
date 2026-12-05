import { beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
	create: vi.fn(),
	findUnique: vi.fn(),
	deleteObject: vi.fn(),
	parseFormData: vi.fn(),
}))

vi.mock('@mjackson/file-storage/local', () => ({
	LocalFileStorage: class {
		remove = vi.fn()
	},
}))
vi.mock('@mjackson/form-data-parser', () => ({
	parseFormData: mocks.parseFormData,
}))
vi.mock('#app/utils/permissions.server.ts', () => ({
	requireUserWithRole: vi.fn(),
}))
vi.mock('#app/utils/db.server.ts', () => ({
	prisma: {
		postVideo: { create: mocks.create, findUnique: mocks.findUnique },
		$disconnect: vi.fn(),
	},
}))
vi.mock('#app/utils/s3.server.ts', () => ({
	getSignedUploadUrl: vi
		.fn()
		.mockResolvedValue('https://storage.example/upload'),
	deleteObject: mocks.deleteObject,
	IMMUTABLE_CACHE_CONTROL: 'public',
}))

import { action } from '../fragments+/videos.create'

beforeEach(() => {
	vi.clearAllMocks()
	mocks.deleteObject.mockResolvedValue(undefined)
})

function requestWithVideo(bytes: string, type: string) {
	const form = new FormData()
	form.append('file', new File([bytes], 'video.mp4', { type }))
	mocks.parseFormData.mockResolvedValue(form)
	return {
		request: new Request('http://localhost', { method: 'POST' }),
	} as never
}

test('rejects a file whose bytes do not match its claimed video type', async () => {
	const result = await action(requestWithVideo('not a video', 'video/mp4'))
	expect(result).toMatchObject({ init: { status: 415 } })
	expect(mocks.create).not.toHaveBeenCalled()
})

test('a failed storage upload leaves no database record and cleans up', async () => {
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValue(new Response(null, { status: 500 })),
	)
	try {
		const result = await action(requestWithVideo('0000ftypisom', 'video/mp4'))
		expect(result).toMatchObject({ init: { status: 500 } })
		expect(mocks.create).not.toHaveBeenCalled()
		expect(mocks.deleteObject).toHaveBeenCalledOnce()
	} finally {
		vi.unstubAllGlobals()
	}
})

test('a database failure cleans up an uploaded video', async () => {
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValue(new Response(null, { status: 200 })),
	)
	mocks.create.mockRejectedValueOnce(new Error('database unavailable'))
	try {
		const result = await action(requestWithVideo('0000ftypisom', 'video/mp4'))
		expect(result).toMatchObject({ init: { status: 500 } })
		expect(mocks.deleteObject).toHaveBeenCalledOnce()
	} finally {
		vi.unstubAllGlobals()
	}
})

test('a successful upload creates a video without deleting the object', async () => {
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValue(new Response(null, { status: 200 })),
	)
	mocks.create.mockResolvedValueOnce({ id: 'video-id' })
	try {
		const result = await action(requestWithVideo('0000ftypisom', 'video/mp4'))
		expect(result).toContain('video-id')
		expect(mocks.create).toHaveBeenCalledOnce()
		expect(mocks.deleteObject).not.toHaveBeenCalled()
	} finally {
		vi.unstubAllGlobals()
	}
})

test('retains a committed video when the database response was lost', async () => {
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
	const form = new FormData()
	form.append(
		'file',
		new File(['0000ftypisom'], 'video.mp4', { type: 'video/mp4' }),
	)
	mocks.parseFormData.mockResolvedValue(form)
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
