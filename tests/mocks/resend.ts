import { faker } from '@faker-js/faker'
import { HttpResponse, http, type HttpHandler } from 'msw'
import { EmailSchema, requireHeader, writeEmail } from './utils.ts'

const { json } = HttpResponse
const failedContactSubjects = new Set<string>()

export const handlers: Array<HttpHandler> = [
	http.post(`https://api.resend.com/emails`, async ({ request }) => {
		requireHeader(request.headers, 'Authorization')
		const body = EmailSchema.parse(await request.json())
		if (
			body.subject.includes('contact-fail-once-') &&
			!failedContactSubjects.has(body.subject)
		) {
			failedContactSubjects.add(body.subject)
			return json(
				{
					name: 'TestDeliveryFailure',
					message: 'Mock delivery failure',
					statusCode: 500,
				},
				{ status: 500 },
			)
		}
		console.info('🔶 mocked email contents:', body)

		const email = await writeEmail(body)

		return json({
			id: faker.string.uuid(),
			from: email.from,
			to: email.to,
			created_at: new Date().toISOString(),
		})
	}),
]
