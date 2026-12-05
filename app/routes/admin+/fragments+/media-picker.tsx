import { type Prisma } from '@prisma/client'
import { prisma } from '#app/utils/db.server.ts'
import { getPostImageSource, getPostVideoSource } from '#app/utils/misc.tsx'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import { type Route } from './+types/media-picker'

const PAGE_SIZE = 12

export async function loader({ request }: Route.LoaderArgs) {
	await requireUserWithRole(request, 'admin')
	const params = new URL(request.url).searchParams
	const media = params.get('media') === 'video' ? 'video' : 'image'
	const query = params.get('query')?.trim() ?? ''
	const requestedPage = Number(params.get('page') ?? 1)
	const page =
		Number.isSafeInteger(requestedPage) &&
		requestedPage >= 1 &&
		requestedPage <= Math.floor(2_147_483_647 / PAGE_SIZE)
			? requestedPage
			: 1
	const where = {
		deletedAt: null,
		...(query && {
			OR: [{ title: { contains: query } }, { altText: { contains: query } }],
		}),
	}
	const options = {
		where,
		select: { id: true, altText: true, title: true, s3Key: true },
		orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
		take: PAGE_SIZE,
		skip: (page - 1) * PAGE_SIZE,
	} satisfies Prisma.PostVideoFindManyArgs

	try {
		const [rows, total] =
			media === 'video'
				? await Promise.all([
						prisma.postVideo.findMany(options),
						prisma.postVideo.count({ where }),
					])
				: await Promise.all([
						prisma.postImage.findMany(options),
						prisma.postImage.count({ where }),
					])

		return {
			status: 'success' as const,
			items: rows.map(({ s3Key, ...item }) => ({
				...item,
				url:
					media === 'video'
						? getPostVideoSource(item.id, { relative: true })
						: getPostImageSource(item.id, { s3Key }),
			})),
			pagination: { page, pageSize: PAGE_SIZE, total },
		}
	} catch (error) {
		console.error('Unable to load fragment media picker', error)
		return { status: 'error' as const }
	}
}
