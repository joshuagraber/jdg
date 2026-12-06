import { Honeypot, SpamError } from 'remix-utils/honeypot/server'
import { i18n } from '#app/i18n/index.ts'

export const honeypot = new Honeypot({
	validFromFieldName: process.env.NODE_ENV === 'test' ? null : undefined,
	encryptionSeed: process.env.HONEYPOT_SECRET,
})

export async function checkHoneypot(formData: FormData) {
	try {
		await honeypot.check(formData)
	} catch (error) {
		if (
			error instanceof SpamError ||
			(error instanceof DOMException &&
				['InvalidCharacterError', 'OperationError'].includes(error.name))
		) {
			throw new Response(i18n._('Form not submitted properly'), { status: 400 })
		}
		throw error
	}
}
