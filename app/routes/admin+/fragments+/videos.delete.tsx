import { data } from 'react-router'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server.ts'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import { type Route } from './+types/videos.delete'

export function loader() {
	return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}

export async function action({ request }: Route.ActionArgs) {
	await requireUserWithRole(request, 'admin')
	const formData = await request.formData()

	const videoId = formData.get('id')
	if (typeof videoId !== 'string') {
		return data({ error: i18n._('Video ID is required') }, { status: 400 })
	}

	try {
		await prisma.postVideo.update({
			where: { id: videoId },
			data: { deletedAt: new Date() },
		})
		return data({ status: 'success' })
	} catch (error) {
		return data(
			{ error: i18n._('Error deleting video'), details: error },
			{ status: 500 },
		)
	}
}
