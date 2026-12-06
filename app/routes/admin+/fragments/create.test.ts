import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { getSessionExpirationDate, sessionKey } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { saveWorkingTranslation } from '#app/utils/publication.server.ts'
import { authSessionStorage } from '#app/utils/session.server.ts'
import { action, loader as loadCreate } from '../fragments+/create'
import { action as edit, loader as loadEdit } from '../fragments+/edit.$id'

beforeEach(async () => {
	vi.stubEnv('FRAGMENTS_PUBLICATION_V2', 'true')
	await prisma.publicationCutover.upsert({
		where: { id: 1 },
		update: { isReconciled: true },
		create: { id: 1, isReconciled: true },
	})
})

afterEach(() => vi.unstubAllEnvs())

async function creator() {
	const author = await prisma.user.create({
		data: {
			email: 'create-retry@example.com',
			username: 'create-retry',
			roles: {
				connectOrCreate: {
					where: { name: 'admin' },
					create: { name: 'admin' },
				},
			},
		},
	})
	const login = await prisma.session.create({
		data: { userId: author.id, expirationDate: getSessionExpirationDate() },
	})
	const session = await authSessionStorage.getSession()
	session.set(sessionKey, login.id)
	const cookie = (await authSessionStorage.commitSession(session)).split(
		';',
	)[0]!
	const creationKey = randomUUID()
	const publishAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
		.toISOString()
		.slice(0, 16)

	return {
		authorId: author.id,
		request(path: string, options?: { method: string; body: FormData }) {
			return new Request(`https://example.com/admin/fragments/${path}`, {
				headers: { cookie },
				...options,
			})
		},
		submit(
			intent: string,
			content = 'Original body',
			schedule = publishAt,
			key = creationKey,
		) {
			const form = new FormData()
			form.set('_creationKey', key)
			form.set('intent', intent)
			form.set('title', 'Retry test')
			form.set('slug', 'retry-test')
			form.set('content', content)
			form.set('publishAt', schedule)
			return action({
				request: new Request('https://example.com/admin/fragments/create', {
					method: 'POST',
					headers: { cookie },
					body: form,
				}),
			} as never)
		},
	}
}

test('create and edit load library images only in legacy mode', async () => {
	const { request, submit, authorId } = await creator()
	await submit('save-draft')
	const post = await prisma.post.findFirstOrThrow({ where: { authorId } })
	const image = await prisma.postImage.create({
		data: { contentType: 'image/webp', s3Key: 'images/preview-test.webp' },
	})
	const findImages = vi.spyOn(prisma.postImage, 'findMany')
	try {
		const create = () => loadCreate({ request: request('create') } as never)
		const edit = () =>
			loadEdit({
				request: request(`edit/${post.id}`),
				params: { id: post.id },
			} as never)
		expect(await create()).not.toHaveProperty('images')
		expect(await edit()).not.toHaveProperty('images')
		expect(findImages).not.toHaveBeenCalled()

		vi.stubEnv('FRAGMENTS_PUBLICATION_V2', 'false')
		expect(await create()).toMatchObject({ images: [{ id: image.id }] })
		expect(await edit()).toMatchObject({ images: [{ id: image.id }] })
		expect(findImages).toHaveBeenCalledTimes(2)
	} finally {
		findImages.mockRestore()
	}
})

test('creating a post with a duplicate slug reports an actionable conflict', async () => {
	const { authorId, submit } = await creator()
	await submit('publish')
	const response = await submit(
		'publish',
		'Second draft body',
		undefined,
		randomUUID(),
	)
	expect(response).toMatchObject({
		data: { error: expect.stringContaining('Choose a different slug') },
		init: { status: 409 },
	})
	const posts = await prisma.post.findMany({
		where: { authorId },
		include: { translations: true, publicationEvents: true },
	})
	expect(posts).toHaveLength(1)
	expect(posts[0]?.translations).toMatchObject([{ content: 'Original body' }])
	expect(posts[0]?.publicationEvents).toHaveLength(1)
})

test('creating a draft cannot claim a slug from another post’s publication history', async () => {
	const { authorId, submit } = await creator()
	expect(await submit('publish')).toMatchObject({ status: 302 })
	const post = await prisma.post.findFirstOrThrow({ where: { authorId } })
	await saveWorkingTranslation({
		postId: post.id,
		locale: 'en',
		expectedVersion: 1,
		data: { title: 'Renamed', slug: 'renamed', content: 'Original body' },
	})
	expect(
		await submit('save-draft', 'Other body', undefined, randomUUID()),
	).toMatchObject({
		data: { error: expect.stringContaining('Choose a different slug') },
		init: { status: 409 },
	})
	expect(await prisma.post.count({ where: { authorId } })).toBe(1)
})

test('publishing required translations rejects another language changed after loading the editor', async () => {
	const { authorId, request, submit } = await creator()
	await prisma.language.upsert({
		where: { locale: 'fr' },
		create: { locale: 'fr', label: 'French', requiredByDefault: true },
		update: { enabled: true, requiredByDefault: true },
	})
	await submit('save-draft')
	const post = await prisma.post.findFirstOrThrow({ where: { authorId } })
	const path = `edit/${post.id}`
	const params = { id: post.id }
	const french = {
		postId: post.id,
		locale: 'fr',
		data: { title: 'French', slug: 'french', content: 'French draft' },
	}
	await saveWorkingTranslation({ ...french, expectedVersion: 0 })
	expect(
		await loadEdit({ request: request(path), params } as never),
	).toMatchObject({ otherRequiredVersions: [{ locale: 'fr', version: 1 }] })
	await saveWorkingTranslation({
		...french,
		expectedVersion: 1,
		data: { ...french.data, content: 'New French draft' },
	})

	const publish = (enVersion: string, frVersion: string) => {
		const body = new FormData()
		body.set('intent', 'publish')
		body.set('locale', 'en')
		body.set('version', enVersion)
		body.set('requiredVersion:fr', frVersion)
		body.set('title', 'English')
		body.set('slug', 'retry-test')
		body.set('content', 'New English draft')
		return edit({
			request: request(path, { method: 'POST', body }),
			params,
		} as never)
	}
	expect(await publish('1', '1')).toMatchObject({
		init: { status: 409 },
	})
	expect(
		await prisma.postPublicationEvent.count({ where: { postId: post.id } }),
	).toBe(0)
	expect(await publish('2', '2')).toMatchObject({ status: 302 })
	const release = await prisma.postRelease.findFirstOrThrow({
		where: { postId: post.id },
		include: {
			entries: { include: { revision: true }, orderBy: { locale: 'asc' } },
		},
	})
	expect(release.entries).toMatchObject([
		{ locale: 'en', revision: { content: 'New English draft' } },
		{ locale: 'fr', revision: { content: 'New French draft' } },
	])
})

test.each(['save-draft', 'publish', 'schedule'])(
	'replaying %s returns the original draft or publication',
	async (intent) => {
		const { authorId, submit } = await creator()
		const original = await submit(intent)
		const replay = await submit(intent)
		expect(original).toBeInstanceOf(Response)
		expect(replay).toBeInstanceOf(Response)
		if (!(original instanceof Response) || !(replay instanceof Response))
			throw new Error('Expected a redirect')

		const posts = await prisma.post.findMany({
			where: { authorId },
			include: { translations: true, publicationEvents: true, releases: true },
		})
		expect(posts).toHaveLength(1)
		const post = posts[0]!
		expect(post.translations).toMatchObject([
			{ content: 'Original body', version: 1 },
		])
		const draftOnly = intent === 'save-draft'
		expect(original.headers.get('Location')).toBe(
			draftOnly ? `/admin/fragments/edit/${post.id}` : '/admin/fragments',
		)
		expect(replay.headers.get('Location')).toBe(
			original.headers.get('Location'),
		)
		expect(post.releases).toHaveLength(draftOnly ? 0 : 1)
		expect(post.publicationEvents).toHaveLength(draftOnly ? 0 : 1)
		expect(post.publicationEvents.every((event) => !event.canceledAt)).toBe(
			true,
		)
	},
)

test('changed input cannot replace a draft created by a previous request', async () => {
	const { authorId, submit } = await creator()
	await submit('save-draft')
	expect(await submit('publish', 'Changed body')).toMatchObject({
		init: { status: 409 },
	})

	const posts = await prisma.post.findMany({
		where: { authorId },
		include: { translations: true, publicationEvents: true },
	})
	expect(posts).toHaveLength(1)
	expect(posts[0]!.translations).toMatchObject([
		{ content: 'Original body', version: 1 },
	])
	expect(posts[0]!.publicationEvents).toHaveLength(0)
})

test('a completed schedule only accepts a replay of its original action and time', async () => {
	const { authorId, submit } = await creator()
	const initial = await submit('schedule')
	expect(initial).toBeInstanceOf(Response)
	const future = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
		.toISOString()
		.slice(0, 16)
	expect(await submit('schedule', 'Original body', future)).toMatchObject({
		init: { status: 409 },
	})
	expect(await submit('publish')).toMatchObject({ init: { status: 409 } })
	expect(await submit('save-draft')).toMatchObject({ init: { status: 409 } })

	const post = await prisma.post.findFirstOrThrow({
		where: { authorId },
		include: { publicationEvents: true },
	})
	expect(post.publicationEvents).toHaveLength(1)
	expect(post.publicationEvents[0]?.canceledAt).toBeNull()
})

test('a retry can publish an unchanged draft after the initial creation committed', async () => {
	const { authorId, submit } = await creator()
	await submit('save-draft')
	const published = await submit('publish')
	expect(published).toBeInstanceOf(Response)
	if (!(published instanceof Response)) throw new Error('Expected a redirect')
	expect(published.headers.get('Location')).toBe('/admin/fragments')
	const posts = await prisma.post.findMany({
		where: { authorId },
		include: { publicationEvents: true },
	})
	expect(posts).toHaveLength(1)
	expect(posts[0]!.publicationEvents).toHaveLength(1)
})

test('a creation retry cannot overwrite or publish a subsequently edited translation', async () => {
	const { authorId, submit } = await creator()
	await submit('save-draft')
	const post = await prisma.post.findFirstOrThrow({ where: { authorId } })
	await saveWorkingTranslation({
		postId: post.id,
		locale: 'en',
		expectedVersion: 1,
		data: {
			title: 'Retry test',
			slug: 'retry-test',
			content: 'Later server edit',
		},
	})
	expect(await submit('publish')).toMatchObject({ init: { status: 409 } })
	expect(
		await prisma.postTranslation.findUnique({
			where: { postId_locale: { postId: post.id, locale: 'en' } },
		}),
	).toMatchObject({ version: 2, content: 'Later server edit' })
	expect(
		await prisma.postPublicationEvent.count({ where: { postId: post.id } }),
	).toBe(0)
})
