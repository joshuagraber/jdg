import { data } from 'react-router'
import { i18n } from '#app/i18n/index.ts'
import { compileMDX } from '#app/utils/mdx.server.ts'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import { type Route } from './+types/preview'

export { rejectResourceRead as loader } from './__post-only.server'

export async function action({ request }: Route.ActionArgs) {
	await requireUserWithRole(request, 'admin')
	const formData = await request.formData()
	const markdown = formData.get('markdown')

	if (typeof markdown !== 'string') {
		return data(
			{ status: 'error', message: i18n._('Missing markdown') } as const,
			{ status: 400 },
		)
	}

	try {
		const result = await compileMDX(markdown, { title: 'preview' })
		return data({ status: 'success', code: result.code } as const)
	} catch (error) {
		return data(
			{
				status: 'error',
				message:
					error instanceof Error
						? error.message
						: i18n._('Unable to render preview'),
			} as const,
			{ status: 400 },
		)
	}
}
