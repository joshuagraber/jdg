import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { getSessionExpirationDate, sessionKey } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { saveWorkingTranslation } from '#app/utils/publication.server.ts'
import { authSessionStorage } from '#app/utils/session.server.ts'
import { action } from '../fragments+/create'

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
		submit(intent: string, content = 'Original body', schedule = publishAt) {
			const form = new FormData()
			form.set('_creationKey', creationKey)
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
