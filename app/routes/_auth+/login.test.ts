import { expect, test } from 'vitest'
import { getPasswordHash } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { action } from './login.tsx'

test.each([undefined, 'text/plain', 'application/json'])(
	'login rejects unsupported content type %s',
	async (contentType) => {
		const request = new Request('https://example.com/login', {
			method: 'POST',
			...(contentType
				? { headers: { 'Content-Type': contentType }, body: 'invalid' }
				: {}),
		})
		await expect(action({ request } as never)).rejects.toMatchObject({
			status: 415,
		})
	},
)

test.each(['urlencoded', 'multipart'])(
	'login accepts valid %s form submissions',
	async (encoding) => {
		const password = 'password123'
		const user = await prisma.user.create({
			data: {
				email: 'user@example.com',
				username: 'testuser',
				password: { create: { hash: await getPasswordHash(password) } },
			},
		})
		const form = new FormData()
		form.set('username', user.username)
		form.set('password', password)
		form.set('redirectTo', '/writing')
		const request = new Request('https://example.com/login', {
			method: 'POST',
			body:
				encoding === 'multipart'
					? form
					: new URLSearchParams({
							username: user.username,
							password,
							redirectTo: '/writing',
						}),
		})
		const response = await action({ request } as never)
		if (!(response instanceof Response)) throw new Error('Expected a response')
		expect(response.status).toBe(302)
		expect(response.headers.get('Location')).toBe('/writing')
		expect(response.headers.get('Set-Cookie')).toBeTruthy()
	},
)
