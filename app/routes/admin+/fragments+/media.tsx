import { Link, useLoaderData } from 'react-router'
import { Notifications } from '#app/components/toaster.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server.ts'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import { type Route } from './+types/media'
import { PostImageManager } from './__image-manager.tsx'
import { getPageParam } from './__pagination-controls.tsx'
import { PostVideoManager } from './__video-manager.tsx'

const PAGE_SIZE = 12

export const handle = { Notifications }

export async function loader({ request }: Route.LoaderArgs) {
	await requireUserWithRole(request, 'admin')
	const page = getPageParam(request, 'imagesPage')
	const [images, total, videos] = await Promise.all([
		prisma.postImage.findMany({
			where: { deletedAt: null },
			select: { id: true, altText: true, title: true, s3Key: true },
			orderBy: { createdAt: 'desc' },
			take: PAGE_SIZE,
			skip: (page - 1) * PAGE_SIZE,
		}),
		prisma.postImage.count({ where: { deletedAt: null } }),
		prisma.postVideo.findMany({
			where: { deletedAt: null },
			select: { id: true, altText: true, title: true },
			orderBy: { createdAt: 'desc' },
		}),
	])
	return {
		images,
		videos,
		pagination: { page, pageSize: PAGE_SIZE, total, paramName: 'imagesPage' },
	}
}

export default function MediaLibrary() {
	const { images, videos, pagination } = useLoaderData<typeof loader>()
	return (
		<div className="container mx-auto max-w-5xl space-y-8 p-6">
			<div className="flex flex-wrap items-center justify-between gap-4">
				<h1 className="text-3xl font-bold">{i18n._('Media library')}</h1>
				<Button asChild variant="outline">
					<Link to="/admin/fragments">{i18n._('Back to posts')}</Link>
				</Button>
			</div>
			<p className="text-sm text-muted-foreground">
				{i18n._(
					'Hidden assets stay visible in existing publications. Replace hidden assets before publishing a new revision.',
				)}
			</p>
			<section>
				<h2>{i18n._('Images')}</h2>
				<PostImageManager
					images={images}
					pagination={pagination}
					paginationTargetId="admin-images"
				/>
			</section>
			<section>
				<h2>{i18n._('Videos')}</h2>
				<PostVideoManager videos={videos} />
			</section>
		</div>
	)
}
