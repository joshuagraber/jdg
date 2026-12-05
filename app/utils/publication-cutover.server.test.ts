import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
	prisma: {
		$disconnect: vi.fn(),
		publicationCutover: { findUnique: vi.fn() },
	},
}))

vi.mock('#app/utils/db.server.ts', () => ({ prisma: mocks.prisma }))

import {
	PublicationCutoverNotReadyError,
	assertLegacyPublicationWritesAllowed,
	assertPublicationV2CutoverReady,
} from './publication-cutover.server.ts'

beforeEach(() => {
	vi.stubEnv('FRAGMENTS_PUBLICATION_V2', 'false')
})

afterEach(() => {
	vi.clearAllMocks()
	vi.unstubAllEnvs()
})

test('rejects legacy writes after reconciliation', async () => {
	mocks.prisma.publicationCutover.findUnique.mockResolvedValue({ isReconciled: true })
	await expect(assertLegacyPublicationWritesAllowed()).rejects.toThrow('Legacy post writes are disabled')
})

test('does not query the marker while the V2 flag is disabled', async () => {
	await expect(assertPublicationV2CutoverReady()).resolves.toBeUndefined()
	expect(mocks.prisma.publicationCutover.findUnique).not.toHaveBeenCalled()
})

test('rejects an enabled V2 flag before reconciliation', async () => {
	process.env.FRAGMENTS_PUBLICATION_V2 = 'true'
	mocks.prisma.publicationCutover.findUnique.mockResolvedValue({
		isReconciled: false,
	})

	await expect(assertPublicationV2CutoverReady()).rejects.toBeInstanceOf(
		PublicationCutoverNotReadyError,
	)
	expect(mocks.prisma.publicationCutover.findUnique).toHaveBeenCalledWith({
		where: { id: 1 },
		select: { isReconciled: true },
	})
})

test('allows V2 reads and writes after reconciliation', async () => {
	process.env.FRAGMENTS_PUBLICATION_V2 = 'true'
	mocks.prisma.publicationCutover.findUnique.mockResolvedValue({
		isReconciled: true,
	})

	await expect(assertPublicationV2CutoverReady()).resolves.toBeUndefined()
})
