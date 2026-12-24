import {
	getFormProps,
	getInputProps,
	getTextareaProps,
	useForm,
} from '@conform-to/react'
import { getZodConstraint, parseWithZod } from '@conform-to/zod/v4'
import {
	useActionData,
	useOutletContext,
	useRouteLoaderData,
	useLocation,
	Form,
	data,
	type MetaFunction,
} from 'react-router'
import { HoneypotInputs } from 'remix-utils/honeypot/react'
import { z } from 'zod'
import { ErrorList, TextareaField, Field } from '#app/components/forms'
import { StatusButton } from '#app/components/ui/status-button.tsx'
import { siteCopy } from '#app/content/site-copy'
import { i18n } from '#app/i18n/index.ts'
import { type loader as rootLoader } from '#app/root.tsx'
import { ContactEmail } from '#app/utils/contact-email.server.tsx'
import { sendEmail } from '#app/utils/email.server.ts'
import { checkHoneypot } from '#app/utils/honeypot.server.ts'
import { useIsPending } from '#app/utils/misc.tsx'
import { useNonce } from '#app/utils/nonce-provider.ts'
import { assertRateLimit } from '#app/utils/rate-limit.server.ts'
import { getClientIPAddress } from '#app/utils/request.server.ts'
import { contactReceiptId, redirectWithToast } from '#app/utils/toast.server.ts'
import { type Route } from './+types/contact'

export const meta: MetaFunction = () => [
	{ title: `${siteCopy.contact.title} | ${siteCopy.site.name}` },
]

const requiredString = (message: string) =>
	z.string({
		error: (issue) => (issue.input === undefined ? message : undefined),
	})

const getContactFormSchema = () =>
	z.object({
		name: requiredString(siteCopy.contact.validation.nameRequired).min(
			1,
			siteCopy.contact.validation.nameRequired,
		),
		email: requiredString(siteCopy.contact.validation.emailRequired).email(
			siteCopy.contact.validation.emailInvalid,
		),
		message: requiredString(siteCopy.contact.validation.messageRequired).min(
			1,
			siteCopy.contact.validation.messageRequired,
		),
	})

export async function action({ request }: Route.ActionArgs) {
	const formData = await request.formData()
	await checkHoneypot(formData)

	const clientIp = getClientIPAddress(request) ?? 'unknown'
	const maxAttempts = Number(process.env.CONTACT_RATE_LIMIT_MAX ?? '0')
	const windowMinutes = Number(
		process.env.CONTACT_RATE_LIMIT_WINDOW_MINUTES ?? '15',
	)
	if (maxAttempts > 0) {
		assertRateLimit(`contact:${clientIp}`, {
			max: maxAttempts,
			windowMs: windowMinutes > 0 ? windowMinutes * 60 * 1000 : undefined,
		})
	}
	const submission = parseWithZod(formData, { schema: getContactFormSchema() })

	if (submission.status !== 'success') {
		return data(
			{ result: submission.reply() },
			{ status: submission.status === 'error' ? 400 : 200 },
		)
	}

	const { name, email, message } = submission.value
	if (containsSuspiciousContent(message)) {
		throw new Response(i18n._('Message rejected'), { status: 400 })
	}
	const to = process.env.JDG_CONTACT_SEND_TO

	if (!to) {
		throw new Error('Contact email address is not configured')
	}

	const sendResult = await sendEmail({
		to,
		subject: i18n._('New Contact Form Submission from {name}', { name }),
		react: <ContactEmail name={name} email={email} message={message} />,
	})
	if (!sendResult || sendResult.status !== 'success') {
		if (sendResult?.status === 'error') {
			console.error('Contact email delivery failed', sendResult.error)
		} else {
			console.error('Contact email delivery returned no result')
		}
		return data(
			{
				result: submission.reply({ formErrors: [siteCopy.contact.sendError] }),
			},
			{ status: 500 },
		)
	}

	return redirectWithToast('/contact?sent=1', {
		id: contactReceiptId,
		type: 'success',
		title: siteCopy.contact.sentTitle,
		description: siteCopy.contact.sentDescription,
	})
}

const suspiciousPatterns = [
	/(https?:\/\/){2,}/i,
	/(<\/?(script|iframe|object)[^>]*>)/i,
	/\[url=/i,
]

function containsSuspiciousContent(message: string) {
	const normalized = message.trim()
	if (normalized.length === 0) return true
	return suspiciousPatterns.some((pattern) => pattern.test(normalized))
}

export default function ContactRoute() {
	const root = useRouteLoaderData<typeof rootLoader>('root')
	const { search } = useLocation()
	if (root?.contactReceipt && new URLSearchParams(search).get('sent') === '1') {
		return (
			<main className="container max-w-3xl pb-24 pt-8 md:pt-16">
				<h1>{siteCopy.contact.sentTitle}</h1>
				<p className="mt-6 text-body-md">{siteCopy.contact.sentDescription}</p>
			</main>
		)
	}

	return <ContactForm />
}

const contactPendingScript = `(() => {
  const form = document.currentScript.previousElementSibling;
  const button = form.querySelector('button[type=submit]');
  const status = form.querySelector('[data-contact-pending]');
  let pending = false;

  form.addEventListener('submit', (event) => {
    if (pending) {
      event.preventDefault();
      return;
    }
    pending = true;
    button.disabled = true;
    status.textContent = status.dataset.contactPending;
  });

  function reset() {
    pending = false;
    button.disabled = false;
    status.textContent = '';
  }

  // A submit can cancel an earlier link navigation. Only watch this POST.
  window.navigation?.addEventListener('navigate', (event) => {
    if (pending && event.formData && event.destination.url === form.action) {
      event.signal.addEventListener('abort', reset, { once: true });
    }
  });
  window.addEventListener('pageshow', (event) => {
    // An initial pageshow can occur after the user has already submitted.
    if (event.persisted || !pending) reset();
  });
})();`

function ContactForm() {
	const nonce = useNonce()
	const actionData = useActionData()
	const isPending = useIsPending()
	const standalone = useOutletContext() === 'contact'
	const [form, fields] = useForm({
		id: 'verify-form',
		// Let the browser validate while there is no hydrated form controller.
		defaultNoValidate: !standalone,
		constraint: getZodConstraint(getContactFormSchema()),
		lastResult: actionData?.result,
		onValidate({ formData }) {
			return parseWithZod(formData, { schema: getContactFormSchema() })
		},
	})

	return (
		<main className="container max-w-3xl pb-24 pt-8 md:pt-16">
			<header className="border-b border-border pb-12">
				<h1>{siteCopy.contact.title}</h1>
				<p className="mt-6 max-w-[55ch] text-body-md md:text-body-lg">
					{siteCopy.contact.intro}
				</p>
			</header>
			<Form
				method="POST"
				{...getFormProps(form)}
				className="mt-12 max-w-xl [&_li]:!text-body-xs"
			>
				<HoneypotInputs />
				<div className="mb-4">
					<ErrorList id={form.errorId} errors={form.errors} />
				</div>
				<Field
					labelProps={{
						htmlFor: fields.name.id,
						children: siteCopy.contact.name,
						className: 'text-base',
					}}
					inputProps={{
						...getInputProps(fields.name, { type: 'text' }),
						autoComplete: 'name',
						className: 'text-base md:text-base',
					}}
					errors={fields.name.errors}
				/>
				<Field
					labelProps={{
						htmlFor: fields.email.id,
						children: siteCopy.contact.email,
						className: 'text-base',
					}}
					inputProps={{
						...getInputProps(fields.email, { type: 'email' }),
						autoComplete: 'email',
						className: 'text-base md:text-base',
					}}
					errors={fields.email.errors}
				/>
				<TextareaField
					labelProps={{
						htmlFor: fields.message.id,
						children: siteCopy.contact.message,
						className: 'text-base',
					}}
					textareaProps={{
						...getTextareaProps(fields.message),
						autoComplete: 'off',
						className: 'text-base md:text-base',
						rows: 5,
					}}
					errors={fields.message.errors}
				/>
				<StatusButton
					className="w-full"
					status={isPending ? 'pending' : (form.status ?? 'idle')}
					type="submit"
					disabled={isPending}
				>
					{siteCopy.contact.submit}
				</StatusButton>
				{standalone && (
					<p
						role="status"
						className="mt-2 text-body-sm empty:mt-0"
						data-contact-pending={siteCopy.contact.sending}
					/>
				)}
			</Form>
			{import.meta.env.SSR && standalone && (
				<script
					nonce={nonce}
					dangerouslySetInnerHTML={{ __html: contactPendingScript }}
				/>
			)}
		</main>
	)
}
