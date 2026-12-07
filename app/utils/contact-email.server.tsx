import * as E from '@react-email/components'
import { getUiLocale, i18n } from '#app/i18n/index.ts'

export function ContactEmail({
	name,
	email,
	message,
}: {
	name: string
	email: string
	message: string
}) {
	return (
		<E.Html lang={getUiLocale()} dir="ltr">
			<E.Container>
				<E.Heading as="h1">
					{i18n._('New message from {domain}', { domain: 'joshuadgraber.com' })}
				</E.Heading>
				<E.Text>
					<strong>{i18n._('Name:')}</strong> {name}
				</E.Text>
				<E.Text>
					<strong>{i18n._('Email:')}</strong> {email}
				</E.Text>
				<E.Text>
					<strong>{i18n._('Message:')}</strong>
				</E.Text>
				<E.Text>{message}</E.Text>
			</E.Container>
		</E.Html>
	)
}
