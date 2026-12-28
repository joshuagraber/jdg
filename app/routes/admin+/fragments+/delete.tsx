import { invariantResponse } from '@epic-web/invariant'
import { type ActionFunctionArgs } from 'react-router'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server.ts'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import { invalidatePostCaches } from '#app/utils/preview-utils.server.ts'
import {
	assertLegacyPublicationWritesAllowed,
	assertPublicationV2CutoverReady,
} from '#app/utils/publication-cutover.server.ts'

export { rejectResourceRead as loader } from './__post-only.server'

export async function action({ request }: ActionFunctionArgs) {
	await requireUserWithRole(request, 'admin')
	const formData = await request.formData()
	const id = formData.get('postId')

	invariantResponse(typeof id === 'string', i18n._('Invalid request'), {
		status: 400,
	})

	const existing = await prisma.post.findUnique({ where: { id } })
	if (process.env.FRAGMENTS_PUBLICATION_V2 === 'true') {
		await assertPublicationV2CutoverReady()
		invariantResponse(existing, i18n._('Not found'), { status: 404 })
		const now = new Date()
		await prisma.$transaction([
			prisma.postPublicationEvent.updateMany({
				where: { postId: id, canceledAt: null, effectiveAt: { gt: now } },
				data: { canceledAt: now },
			}),
			prisma.post.update({ where: { id }, data: { archivedAt: now } }),
		])
		return existing
	}
	await assertLegacyPublicationWritesAllowed()
	const deleted = await prisma.$transaction(async (tx) => {
		// Before cutover these are only the additive backfill snapshots. Remove
		// them with the legacy post so RESTRICT relations do not block deletion.
		const revisions = await tx.postRevision.findMany({
			where: { postId: id },
			select: { id: true },
		})
		const releases = await tx.postRelease.findMany({
			where: { postId: id },
			select: { id: true },
		})
		const revisionIds = revisions.map((revision) => revision.id)
		const releaseIds = releases.map((release) => release.id)
		await tx.postPublicationEvent.deleteMany({ where: { postId: id } })
		await tx.postReleaseEntry.deleteMany({
			where: { releaseId: { in: releaseIds } },
		})
		await tx.postRevisionImage.deleteMany({
			where: { revisionId: { in: revisionIds } },
		})
		await tx.postRevisionVideo.deleteMany({
			where: { revisionId: { in: revisionIds } },
		})
		await tx.postRevision.deleteMany({ where: { postId: id } })
		await tx.postRelease.deleteMany({ where: { postId: id } })
		return tx.post.delete({ where: { id } })
	})

	invariantResponse(deleted, i18n._('Not found'), { status: 404 })

	// Invalidate caches related to this post
	await invalidatePostCaches(
		existing?.content ?? undefined,
		undefined,
		existing?.title ?? undefined,
		undefined,
		existing?.slug ?? undefined,
	)

	return deleted
}
