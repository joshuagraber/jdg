import { render } from '@react-email/components'
import { expect, test } from 'vitest'
import { withPseudoUi, withUiMode } from '#app/i18n/request.server.ts'
import {
	EmailChangeEmail,
	EmailChangeNoticeEmail,
} from './profile.change-email.server.tsx'

test('the account verification email localizes its copy and preserves the code and link', async () => {
	const code = 'AB1234'
	const url = 'https://example.test/verify?token=example'
	const email = <EmailChangeEmail verifyUrl={url} otp={code} />
	const [english, pseudo, spanish] = await Promise.all([
		render(email),
		withPseudoUi(() => render(email)),
		withUiMode('es', () => render(email)),
	])

	expect(english).toContain('JDG Email Change')
	expect(english).toContain('your verification code:')
	expect(pseudo).not.toContain('JDG Email Change')
	expect(pseudo).not.toContain('your verification code:')
	expect(spanish).toContain('lang="es"')
	expect(spanish).toContain('código')
	for (const html of [english, pseudo, spanish]) {
		expect(html).toContain(`<strong>${code}</strong>`)
		expect(html).toContain(`href="${url}"`)
	}
})

test('the account change notice links to the trusted public contact page', async () => {
	const email = <EmailChangeNoticeEmail userId="user-123" />
	const [english, pseudo] = await Promise.all([
		render(email),
		withPseudoUi(() => render(email)),
	])
	for (const html of [english, pseudo]) {
		expect(html).toContain('href="https://www.joshuadgraber.com/contact"')
		expect(html).toContain('user-123')
	}
})
