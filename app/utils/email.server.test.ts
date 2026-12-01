import { afterEach, expect, test, vi } from 'vitest'
import { sendEmail } from './email.server.ts'

afterEach(() => {
	vi.unstubAllEnvs()
	vi.unstubAllGlobals()
})

test('returns a configuration error when production has no Resend key', async () => {
	vi.stubEnv('NODE_ENV', 'production')
	vi.stubEnv('RESEND_API_KEY', '')
	vi.stubEnv('MOCKS', '')

	const result = await sendEmail({
		to: 'recipient@example.com',
		subject: 'Test',
		html: '<p>Test</p>',
		text: 'Test',
	})

	expect(result).toMatchObject({
		status: 'error',
		error: {
			name: 'ConfigurationError',
			message: 'Email service is not configured',
			statusCode: 500,
		},
	})
})

test('returns provider failures instead of treating them as success', async () => {
	vi.stubEnv('NODE_ENV', 'test')
	vi.stubEnv('RESEND_API_KEY', 'test-key')
	vi.stubGlobal(
		'fetch',
		vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						name: 'validation_error',
						message: 'Invalid recipient',
						statusCode: 422,
					}),
					{ status: 422, headers: { 'content-type': 'application/json' } },
				),
		),
	)

	const result = await sendEmail({
		to: 'recipient@example.com',
		subject: 'Test',
		html: '<p>Test</p>',
		text: 'Test',
	})

	expect(result).toMatchObject({
		status: 'error',
		error: { message: 'Invalid recipient', statusCode: 422 },
	})
})

test('allows production mocks to use the mocked provider', async () => {
	vi.stubEnv('NODE_ENV', 'production')
	vi.stubEnv('RESEND_API_KEY', '')
	vi.stubEnv('MOCKS', 'true')
	vi.stubGlobal(
		'fetch',
		vi.fn(
			async () =>
				new Response(JSON.stringify({ id: 'mock-id' }), {
					status: 200,
					headers: { 'content-type': 'application/json' },
				}),
		),
	)

	const result = await sendEmail({
		to: 'recipient@example.com',
		subject: 'Test',
		html: '<p>Test</p>',
		text: 'Test',
	})

	expect(result).toMatchObject({ status: 'success', data: { success: true } })
})
