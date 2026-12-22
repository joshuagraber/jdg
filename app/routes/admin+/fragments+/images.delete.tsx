// app/routes/admin+/fragments+/images.delete.tsx
import { invariantResponse } from '@epic-web/invariant'
import { type ActionFunctionArgs } from 'react-router'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'

export function loader() {
	return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}

export async function action({ request }: ActionFunctionArgs) {
	await requireUserWithRole(request, 'admin')
	const formData = await request.formData()

	const imageId = formData.get('imageId')

	invariantResponse(typeof imageId === 'string', i18n._('Invalid request'), {
		status: 400,
	})

	const deleted = await prisma.postImage.update({
		where: { id: imageId },
		data: { deletedAt: new Date() },
	})

	return deleted
}
