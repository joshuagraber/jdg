import { createStaticHandler } from 'react-router'
import { expect, test, vi } from 'vitest'
import { getSessionExpirationDate, sessionKey } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import {
	publishPost,
	saveWorkingTranslation,
} from '#app/utils/publication.server.ts'
import { authSessionStorage } from '#app/utils/session.server.ts'
import { loader as listImages } from '../../resources+/post-images'
import { loader as listPosts } from '../fragments+/_index'
import {
	action as createPost,
	loader as loadCreate,
} from '../fragments+/create'
import {
	action as deletePost,
	loader as loadDeletePost,
} from '../fragments+/delete'
import { action as editPost, loader as loadEdit } from '../fragments+/edit.$id'
import {
	action as createImage,
	loader as loadCreateImage,
} from '../fragments+/images.create'
import {
	action as deleteImage,
	loader as loadDeleteImage,
} from '../fragments+/images.delete'
import {
	action as editImage,
	loader as loadEditImage,
} from '../fragments+/images.edit'
import {
	action as editLanguages,
	loader as listLanguages,
} from '../fragments+/languages'
import { loader as listMedia } from '../fragments+/media'
import { loader as pickMedia } from '../fragments+/media-picker'
import {
	action as previewMdx,
	loader as loadPreview,
} from '../fragments+/preview'
import {
	action as createVideo,
	loader as loadCreateVideo,
} from '../fragments+/videos.create'
import {
	action as deleteVideo,
	loader as loadDeleteVideo,
} from '../fragments+/videos.delete'
import {
	action as editVideo,
	loader as loadEditVideo,
} from '../fragments+/videos.edit'

async function createSessionCookie(role: 'admin' | 'user') {
	const user = await prisma.user.create({
		data: {
			email: `${role}@example.com`,
			username: role,
			roles: {
				connectOrCreate: { where: { name: role }, create: { name: role } },
			},
		},
	})
	const login = await prisma.session.create({
		data: { userId: user.id, expirationDate: getSessionExpirationDate() },
	})
	const session = await authSessionStorage.getSession()
	session.set(sessionKey, login.id)
	const setCookie = await authSessionStorage.commitSession(session)
	return setCookie.split(';')[0]!
}

const cmsLoaders = {
	listPosts,
	loadCreate,
	loadEdit,
	listLanguages,
	listMedia,
	pickMedia,
	listImages,
}
const cmsActions = {
	createPost,
	editPost,
	deletePost,
	editLanguages,
	createImage,
	editImage,
	deleteImage,
	createVideo,
	editVideo,
	deleteVideo,
	previewMdx,
}

test.each(['false', 'true'])(
	'a signed-in regular user is denied CMS reads and writes with publication v2=%s',
	async (enabled) => {
		const previous = process.env.FRAGMENTS_PUBLICATION_V2
		process.env.FRAGMENTS_PUBLICATION_V2 = enabled
		try {
			const cookie = await createSessionCookie('user')
			for (const [name, loader] of Object.entries(cmsLoaders)) {
				const request = new Request(`https://example.com/${name}`, {
					headers: { cookie },
				})
				await expect(loader({ request } as never), name).rejects.toMatchObject({
					init: { status: 403 },
				})
			}
			for (const [name, action] of Object.entries(cmsActions)) {
				const request = new Request(`https://example.com/${name}`, {
					method: 'POST',
					headers: { cookie },
				})
				await expect(action({ request } as never), name).rejects.toMatchObject({
					init: { status: 403 },
				})
			}
		} finally {
			if (previous === undefined) delete process.env.FRAGMENTS_PUBLICATION_V2
			else process.env.FRAGMENTS_PUBLICATION_V2 = previous
		}
	},
)

test.each([
	{
		path: '/admin/fragments/images/delete',
		loader: loadDeleteImage,
		action: deleteImage,
		resource: 'image',
	},
	{
		path: '/admin/fragments/videos/delete',
		loader: loadDeleteVideo,
		action: deleteVideo,
		resource: 'video',
	},
])(
	'the $resource delete route rejects reads and still accepts authorized POSTs',
	async ({ path, loader, action, resource }) => {
		const handler = createStaticHandler([
			{ id: 'delete', path, loader, action },
		])
		const data = { contentType: `${resource}/test`, s3Key: 'test' }
		const item = await (resource === 'image'
			? prisma.postImage.create({ data })
			: prisma.postVideo.create({ data }))
		const getItem = () =>
			resource === 'image'
				? prisma.postImage.findUniqueOrThrow({ where: { id: item.id } })
				: prisma.postVideo.findUniqueOrThrow({ where: { id: item.id } })
		for (const method of ['GET', 'HEAD']) {
			const request = new Request(`https://example.com${path}`, { method })
			const response = await handler.queryRoute(request, { routeId: 'delete' })
			if (!(response instanceof Response))
				throw new Error('Expected a response')
			expect(response.status).toBe(405)
			expect(response.headers.get('Allow')).toBe('POST')
		}
		expect(await getItem()).toMatchObject({ deletedAt: null })
		const response = await handler
			.queryRoute(
				new Request(`https://example.com${path}`, {
					method: 'POST',
					headers: { cookie: await createSessionCookie('admin') },
					body: new URLSearchParams({
						[resource === 'image' ? 'imageId' : 'id']: item.id,
					}),
				}),
				{ routeId: 'delete' },
			)
			.catch((error: unknown) => {
				if (error instanceof Response) return error
				throw error
			})
		if (resource === 'image') {
			expect(response).toMatchObject({ id: item.id })
		} else {
			if (!(response instanceof Response))
				throw new Error('Expected a response')
			expect(response.status).toBe(200)
			expect(await response.json()).toEqual({ status: 'success' })
		}
		expect(await getItem()).toMatchObject({ deletedAt: expect.any(Date) })
	},
)

test.each([
	['delete', loadDeletePost],
	['preview', loadPreview],
	['images/create', loadCreateImage],
	['images/edit', loadEditImage],
	['videos/create', loadCreateVideo],
	['videos/edit', loadEditVideo],
] as const)(
	'rejects GET and HEAD for the %s action',
	async (resource, loader) => {
		const path = `/admin/fragments/${resource}`
		const handler = createStaticHandler([{ id: resource, path, loader }])
		for (const method of ['GET', 'HEAD']) {
			const request = new Request(`https://example.com${path}`, { method })
			const response = await handler.queryRoute(request, { routeId: resource })
			if (!(response instanceof Response))
				throw new Error('Expected a response')
			expect(response.status).toBe(405)
			expect(response.headers.get('Allow')).toBe('POST')
			expect(await response.text()).toBe('')
		}
	},
)

test('a signed-out request to the editor preview redirects to login', async () => {
	const request = new Request('https://example.com/admin/fragments/preview', {
		method: 'POST',
	})
	const error = await previewMdx({ request } as never).catch(
		(cause: unknown) => cause,
	)
	if (!(error instanceof Response)) throw new Error('Expected a redirect')
	expect(error.status).toBe(302)
	expect(error.headers.get('Location')).toBe(
		'/login?redirectTo=%2Fadmin%2Ffragments%2Fpreview',
	)
})

test('an administrator can browse the media picker', async () => {
	const request = new Request(
		'https://example.com/admin/fragments/media-picker',
		{
			headers: { cookie: await createSessionCookie('admin') },
		},
	)
	await expect(pickMedia({ request } as never)).resolves.toMatchObject({
		items: [],
	})
})

test('the post language list distinguishes live, scheduled, and working content', async () => {
	vi.stubEnv('FRAGMENTS_PUBLICATION_V2', 'true')
	try {
		const cookie = await createSessionCookie('admin')
		const admin = await prisma.user.findUniqueOrThrow({
			where: { username: 'admin' },
		})
		const post = await prisma.post.create({
			data: {
				authorId: admin.id,
				title: 'Legacy title',
				content: 'Legacy body',
				slug: 'test-legacy',
			},
		})
		await prisma.publicationCutover.upsert({
			where: { id: 1 },
			create: { isReconciled: true, reconciledAt: new Date() },
			update: { isReconciled: true, reconciledAt: new Date() },
		})
		await prisma.language.createMany({
			data: [
				{ locale: 'fr', label: 'French', enabled: true },
				{ locale: 'de', label: 'German', enabled: true },
				{ locale: 'it', label: 'Italian', enabled: false },
			],
		})
		await prisma.postLocale.create({ data: { postId: post.id, locale: 'it' } })
		const request = new Request(
			`https://example.com/admin/fragments/edit/${post.id}?locale=fr`,
			{ headers: { cookie } },
		)
		const loadFrench = () =>
			loadEdit({ request, params: { id: post.id } } as never)
		await expect(loadFrench()).resolves.toMatchObject({
			sourceEnglish: {
				title: 'Legacy title',
				content: 'Legacy body',
				saved: false,
			},
		})
		await saveWorkingTranslation({
			postId: post.id,
			locale: 'en',
			expectedVersion: 0,
			data: { title: 'Live title', slug: 'test-en', content: 'Live body' },
		})
		await publishPost({
			postId: post.id,
			createdById: admin.id,
			locales: ['en'],
		})
		await saveWorkingTranslation({
			postId: post.id,
			locale: 'fr',
			expectedVersion: 0,
			data: {
				title: 'Titre français',
				slug: 'test-fr',
				content: 'Corps français',
			},
		})
		await publishPost({
			postId: post.id,
			createdById: admin.id,
			locales: ['fr'],
			effectiveAt: new Date(Date.now() + 86_400_000),
		})
		await saveWorkingTranslation({
			postId: post.id,
			locale: 'fr',
			expectedVersion: 1,
			data: {
				title: 'Titre français',
				slug: 'test-fr',
				content: 'Corps français',
				previewDescription: '',
			},
		})
		await expect(loadFrench()).resolves.toMatchObject({
			postLanguages: expect.arrayContaining([
				expect.objectContaining({ locale: 'fr', status: 'Scheduled' }),
			]),
		})
		await saveWorkingTranslation({
			postId: post.id,
			locale: 'en',
			expectedVersion: 1,
			data: {
				title: 'English draft title',
				slug: 'test-en',
				content: 'English draft body',
			},
		})
		await saveWorkingTranslation({
			postId: post.id,
			locale: 'fr',
			expectedVersion: 2,
			data: {
				title: 'Titre français',
				slug: 'test-fr',
				content: 'Corps français',
				previewDescription: 'Nouveau résumé',
			},
		})

		await expect(loadFrench()).resolves.toMatchObject({
			locale: 'fr',
			otherRequiredVersions: [{ locale: 'en', version: 2 }],
			sourceEnglish: {
				title: 'English draft title',
				content: 'English draft body',
				saved: true,
			},
			postLanguages: [
				{
					locale: 'de',
					added: false,
					required: false,
					status: 'No saved draft',
				},
				{
					locale: 'en',
					added: true,
					required: true,
					status: 'Published · Draft changes',
				},
				{
					locale: 'fr',
					added: true,
					required: false,
					status: 'Scheduled · Draft changes',
				},
				{ locale: 'it', added: false, enabled: false },
			],
		})
		await prisma.post.update({
			where: { id: post.id },
			data: { archivedAt: new Date() },
		})
		await expect(loadFrench()).resolves.toMatchObject({
			archived: true,
			activeEvent: null,
			scheduledEvent: null,
			postLanguages: expect.arrayContaining([
				expect.objectContaining({
					locale: 'en',
					status: 'Draft',
					published: false,
				}),
				expect.objectContaining({
					locale: 'fr',
					status: 'Draft',
					published: false,
				}),
			]),
		})
	} finally {
		vi.unstubAllEnvs()
	}
})
