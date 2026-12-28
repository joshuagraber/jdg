import { invariantResponse } from '@epic-web/invariant'
import { data, type ActionFunctionArgs } from 'react-router'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'

export { rejectResourceRead as loader } from './__post-only.server'

export async function action({ request }: ActionFunctionArgs) {
	await requireUserWithRole(request, 'admin')
	const formData = await request.formData()

	const imageId = formData.get('imageId')

	// Alt text and title are optional, since we can set them to whatever we want on the client
	const altText = (formData.get('altText') as string) ?? ''
	const title = (formData.get('title') as string) ?? ''

	invariantResponse(typeof imageId === 'string', i18n._('Invalid request'), {
		status: 400,
	})

	const updatedImage = await prisma.postImage.update({
		where: { id: imageId },
		data: { altText, title },
	})

	return data(
		{ success: true, image: updatedImage },
		{
			status: 200,
		},
	)
}
