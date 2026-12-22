import {
	getFormProps,
	getInputProps,
	getTextareaProps,
	useForm,
} from '@conform-to/react'
import { getZodConstraint, parseWithZod } from '@conform-to/zod/v4'
import React from 'react'
import {
	data,
	type ActionFunctionArgs,
	type MetaFunction,
	Form,
	Link,
	useActionData,
} from 'react-router'
import { HoneypotInputs } from 'remix-utils/honeypot/react'
import { toast as showToast } from 'sonner'
import { z } from 'zod'
import {
	CheckboxField,
	ErrorList,
	Field,
	OTPField,
	TextareaField,
} from '#app/components/forms.tsx'
import { Spacer } from '#app/components/spacer.tsx'
import { Notifications } from '#app/components/toaster.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { StatusButton } from '#app/components/ui/status-button.tsx'
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from '#app/components/ui/tooltip.tsx'
import { i18n } from '#app/i18n/index.ts'
import { checkHoneypot } from '#app/utils/honeypot.server.ts'
import { useIsPending } from '#app/utils/misc.tsx'
import { type SEOHandle } from '#app/utils/seo.ts'

export const handle: SEOHandle & { Notifications: typeof Notifications } = {
	Notifications,
	getSitemapEntries: () => null,
}

export async function action({ request }: ActionFunctionArgs) {
	const formData = await request.formData()

	await checkHoneypot(formData)

	const submission = await parseWithZod(formData, {
		schema: getTestSchema(),
		async: true,
	})

	try {
		console.log('form action', { submission })
		if (submission.status !== 'success') {
			return data(
				{ result: submission.reply() },
				{ status: submission.status === 'error' ? 400 : 200 },
			)
		}
		return { result: submission.reply() }
	} catch (response: any) {
		return data(
			{
				result: submission.reply({ formErrors: [response.error.message] }),
			},
			{
				status: 500,
			},
		)
	}
}

export const meta: MetaFunction = () => {
	return [{ title: i18n._('Test components | JDG') }]
}

const requiredString = () =>
	z.string({
		error: (issue) =>
			issue.input === undefined
				? i18n._('Invalid input: expected string, received undefined')
				: undefined,
	})

const getTestSchema = () =>
	z.object({
		name: requiredString().min(
			2,
			i18n._('Too small: expected string to have >=2 characters'),
		),
		iceCream: z.enum(['on']).optional(),
		favorites: requiredString(),
		code: requiredString()
			.min(6, i18n._('Too small: expected string to have >=6 characters'))
			.max(6, i18n._('Too big: expected string to have <=6 characters')),
	})

export default function TestComponents() {
	const actionData = useActionData<typeof action>()
	const isPending = useIsPending()
	// const [searchParams] = useSearchParams()
	// const redirectTo = searchParams.get('redirectTo')

	const [form, fields] = useForm({
		id: 'test-form',
		constraint: getZodConstraint(getTestSchema()),
		lastResult: actionData?.result,
		onValidate({ formData }) {
			const result = parseWithZod(formData, { schema: getTestSchema() })
			return result
		},
		shouldRevalidate: 'onBlur',
	})

	React.useEffect(() => {
		showToast.success(i18n._('test success'), { duration: 60000 })
		showToast.info(i18n._('test into'), { duration: 60000 })
		showToast.error(i18n._('test error'), { duration: 60000 })
	}, [])

	return (
		<div className="p-6">
			<h1>{i18n._('Test and re-style components')}</h1>
			<h2>{i18n._('Forms')}</h2>
			<Form method="POST" {...getFormProps(form)}>
				<HoneypotInputs />
				<Field
					labelProps={{
						htmlFor: fields.name.id,
						children: i18n._('Name'),
					}}
					inputProps={{
						...getInputProps(fields.name, { type: 'text' }),
						autoComplete: 'name',
					}}
					errors={fields.name.errors}
				/>
				<CheckboxField
					labelProps={{
						htmlFor: fields.iceCream.id,
						children: i18n._('Do you like ice cream?'),
					}}
					buttonProps={{
						...getInputProps(fields.iceCream, { type: 'checkbox' }),
					}}
					errors={fields.iceCream.errors}
				/>
				<TextareaField
					labelProps={{ children: i18n._('Favorite flavors?') }}
					textareaProps={{
						...getTextareaProps(fields.favorites),
					}}
					errors={fields.favorites.errors}
				/>
				<OTPField
					labelProps={{
						htmlFor: fields.code.id,
						children: i18n._('Code'),
					}}
					inputProps={{
						...getInputProps(fields.code, { type: 'text' }),
						autoFocus: true,
						autoComplete: 'one-time-code',
					}}
					errors={fields.code.errors}
				/>

				<ErrorList errors={form.errors} id={form.errorId} />
				<StatusButton
					className="w-full"
					status={isPending ? 'pending' : (form.status ?? 'idle')}
					type="submit"
					disabled={isPending}
				>
					{i18n._('Submit')}
				</StatusButton>
			</Form>

			<Spacer size="2xs" />

			<h2>{i18n._('Buttons')}</h2>
			<h3>{i18n._('Status buttons')}</h3>
			<div className="flex gap-3">
				<StatusButton status="error">{i18n._('Error')}</StatusButton>
				<StatusButton status="pending">{i18n._('Pending')}</StatusButton>
				<StatusButton status="idle">{i18n._('Idle')}</StatusButton>
				<StatusButton status="success">{i18n._('Success')}</StatusButton>
			</div>

			<Spacer size="2xs" />

			<h3>{i18n._('Variant buttons')}</h3>
			<div className="flex gap-3">
				<Button variant="default">{i18n._('Default')}</Button>
				<Button variant="destructive">{i18n._('Destructive')}</Button>
				<Button variant="ghost">{i18n._('Ghost')}</Button>
				<Button variant="link">{i18n._('Link')}</Button>
				<Button variant="outline">{i18n._('Outline')}</Button>
				<Button variant="secondary">{i18n._('Secondary')}</Button>
			</div>

			<Spacer size="2xs" />

			<h2>{i18n._('Tooltip')}</h2>
			<TooltipProvider>
				<Tooltip>
					<TooltipTrigger>{i18n._('Tooltip trigger')}</TooltipTrigger>
					<TooltipContent>{i18n._('Tooltip content')}</TooltipContent>
				</Tooltip>
			</TooltipProvider>

			<Spacer size="2xs" />
			<TooltipProvider>
				<Tooltip>
					<TooltipTrigger asChild>
						<span>
							{i18n._('Tooltip trigger (as child)')}
							<Icon name="check" />
						</span>
					</TooltipTrigger>
					<TooltipContent>{i18n._('Tooltip content')}</TooltipContent>
				</Tooltip>
			</TooltipProvider>

			<Spacer size="2xs" />

			<h2>{i18n._('Other Colors')}</h2>
			<div className="border-2 border-solid">{i18n._('Border')}</div>
			<div className="bg-accent text-accent-foreground">{i18n._('Accent')}</div>
			<div className="bg-secondary text-secondary-foreground">
				{i18n._('Secondary')}
			</div>
			<div className="bg-primary text-primary-foreground">
				{i18n._('Primary')}
			</div>
			<div className="bg-destructive text-destructive-foreground">
				{i18n._('Destructive')}
			</div>
			<div className="bg-foreground-destructive">
				{i18n._('Foreground destructive')}
			</div>
			<div className="bg-muted text-muted-foreground">{i18n._('Muted')}</div>
			<div className="bg-card text-card-foreground">{i18n._('Card')}</div>
			<div className="bg-popover text-popover-foreground">
				{i18n._('Popover')}
			</div>
			<div className="bg-input">{i18n._('Input')}</div>
			<div className="bg-background">{i18n._('Background')}</div>
			<div className="bg-primary text-primary-foreground">
				{i18n._('Primary')}
			</div>

			<Spacer size="xs" />

			<h2>{i18n._('Miscellaneous')}</h2>

			<div className="flex flex-col">
				<h3>{i18n._('Headings')}</h3>

				<h1>{i18n._('This is an h1 by default')}</h1>
				<h2>{i18n._('This is an h2 by default')}</h2>
				<h3>{i18n._('This is an h3 by default')}</h3>
				<h4>{i18n._('This is an h4 by default')}</h4>
				<h5>{i18n._('This is an h5 by default')}</h5>
				<h6>{i18n._('This is an h6 by default')}</h6>
			</div>

			<div className="mt-6 flex flex-col">
				<h3>{i18n._('Links')}</h3>
				<Link to="/">{i18n._('This is how a link is styled')}</Link>
				<Link to="/">{i18n._('Another one for seeing the difference')}</Link>
			</div>

			<div>
				<h3>{i18n._('Mono')}</h3>

				<pre>{JSON.stringify({ foo: 'bar', baz: 'buzz' }, null, 2)}</pre>
			</div>

			<div className="mt-6 flex flex-col gap-6 sm:flex-row sm:flex-wrap">
				<h2 className="w-full">{i18n._('Theme color palate')}</h2>
				<div>
					{new Array(5).fill(null).map((_, i) => {
						return (
							<div className="flex items-center gap-2" key={i}>
								<div
									className="h-20 w-20"
									style={{
										backgroundColor: `hsl(var(--neutral-${i}))`,
									}}
								/>
								<p>{`neutral-${i}`}</p>
							</div>
						)
					})}
				</div>

				<div>
					{new Array(10).fill(null).map((_, i) => {
						return (
							<div className="flex items-center gap-2" key={i}>
								<div
									className="h-20 w-20"
									style={{
										backgroundColor: `hsl(var(--theme-${i}))`,
									}}
								/>
								<p>{`theme-${i}`}</p>
							</div>
						)
					})}
				</div>
			</div>
		</div>
	)
}
