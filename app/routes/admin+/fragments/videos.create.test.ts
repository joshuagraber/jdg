import { type parseFormData as parseMultipartFormData } from '@mjackson/form-data-parser'
import { beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
	create: vi.fn(),
	findUnique: vi.fn(),
	deleteObject: vi.fn(),
	remove: vi.fn(),
	parseFormData: vi.fn(),
	set: vi.fn(),
	get: vi.fn(),
}))

vi.mock('@mjackson/file-storage/local', () => ({
	LocalFileStorage: class {
		remove = mocks.remove
		set = mocks.set
		get = mocks.get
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

const vtt = 'WEBVTT\n\n00:00.000 --> 00:01.000\nBonjour !'

beforeEach(() => {
	vi.clearAllMocks()
	mocks.deleteObject.mockResolvedValue(undefined)
	mocks.remove.mockResolvedValue(undefined)
})

function requestWithVideo(bytes: string, type: string) {
	const form = new FormData()
	form.append('file', new File([bytes], 'video.mp4', { type }))
	mocks.parseFormData.mockResolvedValue(form)
	return {
		request: new Request('http://localhost', { method: 'POST' }),
	} as never
}

function requestWithCaptions(captions: File) {
	const form = new FormData()
	form.append(
		'file',
		new File(['0000ftypisom'], 'video.mp4', { type: 'video/mp4' }),
	)
	form.append('captions', captions)
	form.append('captionsLanguage', 'fr-ca')
	mocks.parseFormData.mockResolvedValue(form)
	return {
		request: new Request('http://localhost', { method: 'POST', body: form }),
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
			id: 'video-id',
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

test('validates caption text before uploading the video', async () => {
	const upload = vi.spyOn(globalThis, 'fetch')
	const result = await action(
		requestWithCaptions(new File(['<html>'], 'bad.vtt')),
	)
	expect(result).toMatchObject({ init: { status: 400 } })
	expect(upload).not.toHaveBeenCalled()
	expect(mocks.create).not.toHaveBeenCalled()
})

test('bounds caption file buffering with the actual multipart parser', async () => {
	const { parseFormData } = await vi.importActual<{
		parseFormData: typeof parseMultipartFormData
	}>('@mjackson/form-data-parser')
	mocks.parseFormData.mockImplementationOnce(parseFormData)
	mocks.set.mockImplementationOnce(async (_key, upload) => upload.arrayBuffer())
	mocks.get.mockResolvedValueOnce(
		new File(['0000ftypisom'], 'video.mp4', { type: 'video/mp4' }),
	)
	const upload = vi.spyOn(globalThis, 'fetch')
	const result = await action(
		requestWithCaptions(
			new File([new Uint8Array(256 * 1024 + 1)], 'large.vtt'),
		),
	)
	expect(result).toMatchObject({ init: { status: 413 } })
	expect(upload).not.toHaveBeenCalled()
	expect(mocks.create).not.toHaveBeenCalled()
	expect(mocks.remove).toHaveBeenCalledOnce()
})

test('stores the caption and canonical language atomically and returns its immutable URL', async () => {
	vi.spyOn(globalThis, 'fetch').mockResolvedValue(
		new Response(null, { status: 200 }),
	)
	mocks.create.mockResolvedValueOnce({
		id: 'video-id',
		captions: { language: 'fr-CA' },
	})
	const result = await action(
		requestWithCaptions(new File([vtt], 'captions.vtt')),
	)
	expect(mocks.create).toHaveBeenCalledWith(
		expect.objectContaining({
			data: expect.objectContaining({
				captions: { create: { vtt, language: 'fr-CA' } },
			}),
		}),
	)
	expect(result).toEqual({
		url: '/resources/post-videos/video-id',
		captionsUrl: '/resources/post-video-captions/video-id',
		captionsLanguage: 'fr-CA',
	})
})

test('reuses the committed captions on an idempotent retry', async () => {
	mocks.findUnique.mockResolvedValueOnce({
		id: 'video-id',
		captions: { language: 'fr-CA' },
	})
	const result = await action({
		request: new Request('http://localhost', {
			method: 'POST',
			headers: { 'Idempotency-Key': '4c5e995d-b2f8-4de7-bc6e-f8fc77288716' },
		}),
	} as never)
	expect(result).toMatchObject({
		captionsUrl: '/resources/post-video-captions/video-id',
		captionsLanguage: 'fr-CA',
	})
	expect(mocks.parseFormData).not.toHaveBeenCalled()
	expect(mocks.create).not.toHaveBeenCalled()
})
