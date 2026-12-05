import { prisma } from '#app/utils/db.server.ts'

export class PublicationCutoverNotReadyError extends Error {
	readonly code = 'publication_cutover_not_ready'

	constructor() {
		super('Publication V2 is enabled but its reconciliation has not completed.')
		this.name = 'PublicationCutoverNotReadyError'
	}
}

type CutoverClient = {
	publicationCutover: {
		findUnique(args: {
			where: { id: number }
			select: { isReconciled: true }
		}): Promise<{ isReconciled: boolean } | null>
	}
}

/**
 * Call before any V2 loader or mutation. The flag is intentionally checked
 * first so the old application keeps working while the marker is false.
 */
export async function assertPublicationV2CutoverReady(
	client: CutoverClient = prisma,
) {
	if (process.env.FRAGMENTS_PUBLICATION_V2 !== 'true') return
	const marker = await client.publicationCutover.findUnique({
		where: { id: 1 },
		select: { isReconciled: true },
	})
	if (!marker?.isReconciled) throw new PublicationCutoverNotReadyError()
}

/** Once reconciled, old-model writes would diverge from the new snapshots. */
export async function assertLegacyPublicationWritesAllowed(client: CutoverClient = prisma) {
	if (process.env.FRAGMENTS_PUBLICATION_V2 === 'true') return
	const marker = await client.publicationCutover.findUnique({
		where: { id: 1 },
		select: { isReconciled: true },
	})
	if (marker?.isReconciled) throw new Error('Legacy post writes are disabled after publication reconciliation.')
}
