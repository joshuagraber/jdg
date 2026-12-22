import { format } from 'date-fns'
import { enUS, es } from 'date-fns/locale'
import {
	type LoaderFunctionArgs,
	Link,
	Outlet,
	useLoaderData,
} from 'react-router'
import { ClientOnly } from 'remix-utils/client-only'
import { Notifications } from '#app/components/toaster.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { getUiLocale, i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import { getPublicFragmentPath } from '#app/utils/public-fragment-seo.ts'
import { assertPublicationV2CutoverReady } from '#app/utils/publication-cutover.server.ts'
import { type SEOHandle } from '#app/utils/seo.ts'
import { DeletePost } from './__deleters'
import { getPageParam, PaginationControls } from './__pagination-controls.tsx'

const POSTS_PAGE_SIZE = 20

export const handle: SEOHandle & { Notifications: typeof Notifications } = {
	Notifications,
	getSitemapEntries: () => null,
}

export async function loader({ request }: LoaderFunctionArgs) {
	await requireUserWithRole(request, 'admin')
	const postsPage = getPageParam(request, 'postsPage')
	const publicationMode = process.env.FRAGMENTS_PUBLICATION_V2 === 'true'
	if (publicationMode) await assertPublicationV2CutoverReady()
	const where = publicationMode ? { archivedAt: null } : undefined

	const [posts, postsTotal] = await Promise.all([
		prisma.post.findMany({
			where,
			select: {
				id: true,
				title: true,
				slug: true,
				publishAt: true,
				createdAt: true,
				updatedAt: true,
			},
			orderBy: publicationMode
				? [{ updatedAt: 'desc' }]
				: [
						{ publishAt: { sort: 'desc', nulls: 'first' } },
						{ createdAt: 'desc' },
					],
			take: POSTS_PAGE_SIZE,
			skip: (postsPage - 1) * POSTS_PAGE_SIZE,
		}),
		prisma.post.count({ where }),
	])

	const now = new Date()
	const postIds = posts.map((post) => post.id)
	const [translations, events] =
		publicationMode && postIds.length
			? await Promise.all([
					prisma.postTranslation.findMany({
						where: { postId: { in: postIds }, locale: 'en' },
					}),
					prisma.postPublicationEvent.findMany({
						where: { postId: { in: postIds }, canceledAt: null },
						orderBy: [
							{ effectiveAt: 'desc' },
							{ releaseId: 'asc' },
							{ createdAt: 'desc' },
							{ id: 'desc' },
						],
						include: {
							release: {
								include: {
									entries: {
										where: { locale: 'en' },
										include: { revision: true },
									},
								},
							},
						},
					}),
				])
			: [[], []]
	const displayPosts = posts.map((post) => {
		const locale = getUiLocale() === 'es' ? es : enUS
		const created = format(post.createdAt, 'dd MMM yyyy', { locale })
		if (!publicationMode)
			return {
				...post,
				created,
				status: post.publishAt
					? i18n._('Published {date}', {
							date: format(post.publishAt, 'dd MMM yyyy, hh:mm aaaa', {
								locale,
							}),
						})
					: i18n._('Draft'),
				publicSlug: post.publishAt && post.publishAt <= now ? post.slug : null,
			}
		const draft = translations.find((item) => item.postId === post.id)
		const postEvents = events.filter((event) => event.postId === post.id)
		const active = postEvents.find((event) => event.effectiveAt <= now)
		const scheduled = postEvents
			.filter((event) => event.effectiveAt > now)
			.at(-1)
		const published = active?.release?.entries[0]?.revision
		const status = scheduled
			? i18n._('Scheduled {date}', {
					date: format(scheduled.effectiveAt, 'dd MMM yyyy, hh:mm aaaa', {
						locale,
					}),
				})
			: published
				? i18n._('Published {date}', {
						date: format(active!.effectiveAt, 'dd MMM yyyy, hh:mm aaaa', {
							locale,
						}),
					})
				: i18n._('Draft')
		return {
			...post,
			created,
			title: draft?.title || post.title,
			status,
			publicSlug: published?.slug ?? null,
		}
	})
	return {
		posts: displayPosts,
		publicationMode,
		postsPagination: {
			page: postsPage,
			pageSize: POSTS_PAGE_SIZE,
			total: postsTotal,
			paramName: 'postsPage',
		},
	}
}

export default function AdminPosts() {
	const { posts, postsPagination, publicationMode } =
		useLoaderData<typeof loader>()

	return (
		<div className="p-8">
			<h1 className="font-bold">{i18n._('Manage Posts')}</h1>
			<Link to="/fragments" prefetch="none">
				{i18n._('View fragments')}
			</Link>
			<div
				id="admin-posts"
				className="mb-6 flex scroll-mt-8 flex-wrap items-center justify-between"
			>
				<h2>{i18n._('Manage posts')}</h2>
				<div className="flex gap-2">
					{publicationMode ? (
						<Button asChild variant="outline">
							<Link to="languages">{i18n._('Languages')}</Link>
						</Button>
					) : null}
					<Button asChild variant="outline">
						<Link to="media">{i18n._('Media library')}</Link>
					</Button>
					<Button asChild>
						<Link to="create">{i18n._('New Post')}</Link>
					</Button>
				</div>
			</div>
			<div className="space-y-4">
				<Outlet />
				<>
					{posts.map((post) => (
						<div
							key={post.id}
							className="flex flex-col items-start justify-between gap-4 rounded-lg border p-4 md:flex-row md:items-center md:gap-0"
						>
							<div>
								<h2 className="text-xl font-semibold">{post.title}</h2>
								<div className="flex gap-2 text-sm text-muted-foreground">
									<span>
										<ClientOnly
											fallback={i18n._('Created {date}', {
												date: post.created,
											})}
										>
											{() =>
												i18n._('Created {date}', {
													date: format(post.createdAt, 'dd MMM yyyy', {
														locale: getUiLocale() === 'es' ? es : enUS,
													}),
												})
											}
										</ClientOnly>
									</span>
									<span>•</span>
									<span>{post.status}</span>
									{post.publicSlug ? (
										<>
											<span>•</span>
											<Link
												to={getPublicFragmentPath('en', post.publicSlug)}
												prefetch="none"
											>
												{i18n._('View post')}
											</Link>
										</>
									) : null}
								</div>
							</div>

							<div className="flex items-center gap-2">
								<Button asChild variant="default">
									<Link
										className="text-primary-foreground no-underline hover:text-primary-foreground"
										to={`edit/${post.id}`}
										prefetch="none"
									>
										{i18n._('Edit')}
									</Link>
								</Button>
								<DeletePost
									postId={post.id}
									publicationMode={publicationMode}
								/>
							</div>
						</div>
					))}
				</>
				<PaginationControls
					label={i18n._('Posts pagination')}
					pagination={postsPagination}
					targetId="admin-posts"
				/>
			</div>
		</div>
	)
}
