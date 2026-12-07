import { invariant } from '@epic-web/invariant'
import * as E from '@react-email/components'
import { data } from 'react-router'
import { getUiLocale, i18n } from '#app/i18n/index.ts'
import { Trans } from '#app/i18n/trans.tsx'
import {
	requireRecentVerification,
	type VerifyFunctionArgs,
} from '#app/routes/_auth+/verify.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { sendEmail } from '#app/utils/email.server.ts'
import { redirectWithToast } from '#app/utils/toast.server.ts'
import { verifySessionStorage } from '#app/utils/verification.server.ts'
import { newEmailAddressSessionKey } from './profile.change-email'

export async function handleVerification({
	request,
	submission,
}: VerifyFunctionArgs) {
	await requireRecentVerification(request)
	invariant(
		submission.status === 'success',
		'Submission should be successful by now',
	)

	const verifySession = await verifySessionStorage.getSession(
		request.headers.get('cookie'),
	)
	const newEmail = verifySession.get(newEmailAddressSessionKey)
	if (!newEmail) {
		return data(
			{
				result: submission.reply({
					formErrors: [
						i18n._(
							'You must submit the code on the same device that requested the email change.',
						),
					],
				}),
			},
			{ status: 400 },
		)
	}
	const preUpdateUser = await prisma.user.findFirstOrThrow({
		select: { email: true },
		where: { id: submission.value.target },
	})
	const user = await prisma.user.update({
		where: { id: submission.value.target },
		select: { id: true, email: true, username: true },
		data: { email: newEmail },
	})

	void sendEmail({
		to: preUpdateUser.email,
		subject: i18n._('Your account email has changed'),
		react: <EmailChangeNoticeEmail userId={user.id} />,
	})

	return redirectWithToast(
		'/settings/profile',
		{
			title: i18n._('Email Changed'),
			type: 'success',
			description: i18n._('Your email has been changed to {email}', {
				email: user.email,
			}),
		},
		{
			headers: {
				'set-cookie': await verifySessionStorage.destroySession(verifySession),
			},
		},
	)
}

export function EmailChangeEmail({
	verifyUrl,
	otp,
}: {
	verifyUrl: string
	otp: string
}) {
	return (
		<E.Html lang={getUiLocale()} dir="ltr">
			<E.Container>
				<h1>
					<E.Text>{i18n._('JDG Email Change')}</E.Text>
				</h1>
				<p>
					<E.Text>
						<Trans
							id="Here's your verification code: <0/>"
							components={{ 0: <strong>{otp}</strong> }}
						/>
					</E.Text>
				</p>
				<p>
					<E.Text>{i18n._('Or click the link:')}</E.Text>
				</p>
				<E.Link href={verifyUrl}>{verifyUrl}</E.Link>
				<E.Text>{i18n._('This code expires in 10 minutes.')}</E.Text>
			</E.Container>
		</E.Html>
	)
}

export function EmailChangeNoticeEmail({ userId }: { userId: string }) {
	return (
		<E.Html lang={getUiLocale()} dir="ltr">
			<E.Container>
				<h1>
					<E.Text>{i18n._('Your JDG email has been changed')}</E.Text>
				</h1>
				<p>
					<E.Text>
						{i18n._(
							"We're writing to let you know that your JDG email has been changed.",
						)}
					</E.Text>
				</p>
				<p>
					<E.Text>
						<Trans
							id="If you didn't change your email address, please <0>get in touch</0> immediately."
							components={{
								0: <E.Link href="https://www.joshuadgraber.com/contact" />,
							}}
						/>
					</E.Text>
				</p>
				<p>
					<E.Text>{i18n._('Your Account ID: {userId}', { userId })}</E.Text>
				</p>
			</E.Container>
		</E.Html>
	)
}
