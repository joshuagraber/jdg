// app/routes/admin+/fragments+/images.delete.tsx
import { invariantResponse } from '@epic-web/invariant'
import { type ActionFunctionArgs } from 'react-router'
import { prisma } from '#app/utils/db.server'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'

export async function action({ request }: ActionFunctionArgs) {
	await requireUserWithRole(request, 'admin')
	const formData = await request.formData()

	const imageId = formData.get('imageId')

	invariantResponse(typeof imageId === 'string', 'Invalid request', {
		status: 400,
	})

	const deleted = await prisma.postImage.update({
		where: { id: imageId },
		data: { deletedAt: new Date() },
	})

	return deleted
}
