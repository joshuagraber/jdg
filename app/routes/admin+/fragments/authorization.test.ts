import { expect, test } from 'vitest'
import { getSessionExpirationDate, sessionKey } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { authSessionStorage } from '#app/utils/session.server.ts'
import { loader as listImages } from '../../resources+/post-images'
import { loader as listPosts } from '../fragments+/_index'
import {
	action as createPost,
	loader as loadCreate,
} from '../fragments+/create'
import { action as deletePost } from '../fragments+/delete'
import { action as editPost, loader as loadEdit } from '../fragments+/edit.$id'
import { action as createImage } from '../fragments+/images.create'
import { action as deleteImage } from '../fragments+/images.delete'
import { action as editImage } from '../fragments+/images.edit'
import {
	action as editLanguages,
	loader as listLanguages,
} from '../fragments+/languages'
import { loader as listMedia } from '../fragments+/media'
import { loader as pickMedia } from '../fragments+/media-picker'
import { action as previewMdx } from '../fragments+/preview'
import { action as createVideo } from '../fragments+/videos.create'
import { action as deleteVideo } from '../fragments+/videos.delete'
import { action as editVideo } from '../fragments+/videos.edit'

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
