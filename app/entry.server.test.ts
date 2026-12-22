import * as Sentry from '@sentry/remix'
import { createStaticHandler } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handleError } from './entry.server.tsx'
import {
	action as notFoundAction,
	loader as notFoundLoader,
} from './routes/$.tsx'
import {
	action as languageAction,
	loader as languageLoader,
} from './routes/resources+/ui-language.ts'

vi.mock('@sentry/remix', () => ({
	captureException: vi.fn(),
	captureRemixServerException: vi.fn(),
}))
vi.mock('./i18n/index.ts', () => ({
	getUiLocale: () => 'en',
	i18n: { _: (message: string) => message },
	uiLanguageCookie: 'language',
}))
vi.mock('./utils/env.server.ts', () => ({ init: vi.fn(), getEnv: () => ({}) }))

describe('server error reporting', () => {
	beforeEach(() => {
		vi.clearAllMocks()
		vi.spyOn(console, 'error').mockImplementation(() => {})
	})

	it('does not report a router-generated 405 for POST to a route without an action', async () => {
		const request = new Request('https://example.com/', { method: 'POST' })
		const result = await createStaticHandler([
			{ id: 'root', path: '/', loader: () => null },
		]).query(request)
		if (result instanceof Response) throw new Error('Expected router context')
		const error = Object.values(result.errors ?? {})[0]
		expect(error).toMatchObject({ status: 405, internal: true })
		handleError(error, { request } as Parameters<typeof handleError>[1])
		expect(Sentry.captureException).not.toHaveBeenCalled()
		expect(Sentry.captureRemixServerException).not.toHaveBeenCalled()
	})

	it('does not report a router-generated 404 for an unmatched path', async () => {
		const request = new Request('https://example.com/unknown')
		const result = await createStaticHandler([
			{ id: 'root', path: '/', loader: () => null },
		]).query(request)
		if (result instanceof Response) throw new Error('Expected router context')
		const error = Object.values(result.errors ?? {})[0]
		expect(error).toMatchObject({ status: 404, internal: true })
		handleError(error, { request } as Parameters<typeof handleError>[1])
		expect(Sentry.captureException).not.toHaveBeenCalled()
		expect(Sentry.captureRemixServerException).not.toHaveBeenCalled()
	})

	it('still reports application-generated 404 errors passed to handleError', async () => {
		const request = new Request('https://example.com/')
		const result = await createStaticHandler([
			{
				id: 'root',
				path: '/',
				loader: () => {
					throw new Response('Missing', { status: 404 })
				},
			},
		]).query(request)
		if (result instanceof Response) throw new Error('Expected router context')
		const error = Object.values(result.errors ?? {})[0]
		expect(error).toMatchObject({ status: 404, internal: false })
		handleError(error, { request } as Parameters<typeof handleError>[1])
		expect(Sentry.captureException).toHaveBeenCalledWith(error)
	})

	it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])(
		'handles %s requests to an unknown path with the splat 404',
		async (method) => {
			const request = new Request('https://example.com/xmlrpc.php', { method })
			const result = await createStaticHandler([
				{
					id: 'splat',
					path: '*',
					loader: notFoundLoader,
					action: notFoundAction,
				},
			]).query(request)
			if (result instanceof Response) throw new Error('Expected router context')
			expect(result.statusCode).toBe(404)
			expect(result.errors?.splat).toMatchObject({
				status: 404,
				internal: false,
				data: 'Not found',
			})
		},
	)

	it('still reports application exceptions', () => {
		const error = new Error('unexpected failure')
		const request = new Request('https://example.com/')
		handleError(error, { request } as Parameters<typeof handleError>[1])
		expect(Sentry.captureRemixServerException).toHaveBeenCalledWith(
			error,
			'remix.server',
			request,
		)
	})

	it('still reports explicitly produced 405 errors', () => {
		const error = {
			status: 405,
			statusText: 'Method Not Allowed',
			data: '',
			internal: false,
		}
		const request = new Request('https://example.com/')
		handleError(error, { request } as Parameters<typeof handleError>[1])
		expect(Sentry.captureException).toHaveBeenCalledWith(error)
	})

	it('still reports router 405 errors on other routes', () => {
		const error = {
			status: 405,
			statusText: 'Method Not Allowed',
			data: '',
			internal: true,
		}
		const request = new Request('https://example.com/other', { method: 'POST' })
		handleError(error, { request } as Parameters<typeof handleError>[1])
		expect(Sentry.captureException).toHaveBeenCalledWith(error)
	})

	it('returns method not allowed when a crawler requests the language action', async () => {
		const request = new Request('https://example.com/resources/ui-language')
		const handler = createStaticHandler([
			{
				id: 'language',
				path: '/resources/ui-language',
				loader: languageLoader,
			},
		])
		const response = await handler.queryRoute(request, { routeId: 'language' })
		expect(response).toBeInstanceOf(Response)
		if (!(response instanceof Response)) throw new Error('Expected response')
		expect(response.status).toBe(405)
		expect(response.headers.get('Allow')).toBe('POST')
	})

	it('continues accepting language changes', async () => {
		const request = new Request('https://example.com/resources/ui-language', {
			method: 'POST',
			body: new URLSearchParams({ language: 'es', returnTo: '/writing' }),
		})
		const response = await languageAction({ request } as Parameters<
			typeof languageAction
		>[0])
		expect(response.status).toBe(303)
		expect(response.headers.get('Location')).toBe('/writing')
		expect(response.headers.get('Set-Cookie')).toContain('language=es')
	})
})
