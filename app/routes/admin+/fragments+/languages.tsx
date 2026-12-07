import { data, Form, Link, useActionData, useLoaderData } from 'react-router'
import { Button } from '#app/components/ui/button.tsx'
import { Checkbox } from '#app/components/ui/checkbox.tsx'
import { Input } from '#app/components/ui/input.tsx'
import { Label } from '#app/components/ui/label.tsx'
import { i18n } from '#app/i18n/index.ts'
import { prisma } from '#app/utils/db.server.ts'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import { assertPublicationV2CutoverReady } from '#app/utils/publication-cutover.server.ts'
import { normalizeLocale } from '#app/utils/publication.server.ts'
import { type Route } from './+types/languages'

async function requirePublicationMode() {
	if (process.env.FRAGMENTS_PUBLICATION_V2 !== 'true')
		throw new Response(i18n._('Not found'), { status: 404 })
	await assertPublicationV2CutoverReady()
}

export async function loader({ request }: Route.LoaderArgs) {
	await requireUserWithRole(request, 'admin')
	await requirePublicationMode()
	return {
		languages: await prisma.language.findMany({ orderBy: { locale: 'asc' } }),
	}
}

export async function action({ request }: Route.ActionArgs) {
	await requireUserWithRole(request, 'admin')
	await requirePublicationMode()
	const form = await request.formData()
	const rawLocale = String(form.get('locale') ?? '').trim()
	const label = String(form.get('label') ?? '').trim()
	const direction = form.get('direction') === 'rtl' ? 'rtl' : 'ltr'
	const locale = normalizeLocale(rawLocale)
	if (rawLocale && !locale) {
		return data(
			{ error: i18n._('Enter a valid language code, such as fr or pt-BR.') },
			{ status: 400 },
		)
	}
	if (!locale || !label)
		return data(
			{ error: i18n._('Enter a language code and name.') },
			{ status: 400 },
		)
	const enabled = locale === 'en' || form.has('enabled')
	const requiredByDefault = locale === 'en' || form.has('required')
	if (requiredByDefault && !enabled)
		return data(
			{ error: i18n._('A required language must be enabled.') },
			{ status: 400 },
		)
	await prisma.language.upsert({
		where: { locale },
		create: { locale, label, direction, enabled, requiredByDefault },
		update: { label, direction, enabled, requiredByDefault },
	})
	return { success: true }
}

export default function Languages() {
	const { languages } = useLoaderData<typeof loader>()
	const result = useActionData<typeof action>()
	return (
		<div className="container mx-auto max-w-3xl space-y-8 p-6">
			<div className="flex items-center justify-between gap-4">
				<h1>{i18n._('Languages')}</h1>
				<Button asChild variant="outline">
					<Link to="/admin/fragments">{i18n._('Back to posts')}</Link>
				</Button>
			</div>
			<p>
				{i18n._(
					'If a required language isn’t published yet, add a complete draft for it before publishing or scheduling. Changes here do not remove published posts or alter scheduled publications.',
				)}
			</p>
			{result && 'error' in result ? (
				<p role="alert" className="text-destructive">
					{result.error}
				</p>
			) : null}
			{result && 'success' in result ? (
				<p role="status">{i18n._('Language saved.')}</p>
			) : null}
			{languages.map((language) => (
				<LanguageForm key={language.locale} language={language} />
			))}
			<section className="space-y-3">
				<h2>{i18n._('Add language')}</h2>
				<LanguageForm />
			</section>
		</div>
	)
}

function LanguageForm({
	language,
}: {
	language?: {
		locale: string
		label: string
		direction: string
		enabled: boolean
		requiredByDefault: boolean
	}
}) {
	const id = language?.locale ?? 'new'
	return (
		<Form method="post" className="space-y-3 rounded-lg border p-4">
			<div>
				<Label htmlFor={`${id}-locale`}>{i18n._('Language code')}</Label>
				<Input
					id={`${id}-locale`}
					name="locale"
					defaultValue={language?.locale}
					readOnly={Boolean(language)}
					required
					placeholder="fr"
				/>
			</div>
			<div>
				<Label htmlFor={`${id}-label`}>{i18n._('Name')}</Label>
				<Input
					id={`${id}-label`}
					name="label"
					defaultValue={language?.label}
					required
					placeholder="Français"
				/>
			</div>
			<div>
				<Label htmlFor={`${id}-direction`}>{i18n._('Text direction')}</Label>
				<select
					id={`${id}-direction`}
					name="direction"
					defaultValue={language?.direction ?? 'ltr'}
					className="block min-h-11 w-full rounded-md border border-input bg-background px-3"
				>
					<option value="ltr">{i18n._('Left to right')}</option>
					<option value="rtl">{i18n._('Right to left')}</option>
				</select>
			</div>
			<div className="flex items-center gap-2">
				<Checkbox
					id={`${id}-enabled`}
					name="enabled"
					defaultChecked={language?.enabled ?? true}
				/>
				<Label htmlFor={`${id}-enabled`}>{i18n._('Language enabled')}</Label>
			</div>
			<div className="flex items-center gap-2">
				<Checkbox
					id={`${id}-required`}
					name="required"
					defaultChecked={language?.requiredByDefault ?? false}
				/>
				<Label htmlFor={`${id}-required`}>
					{i18n._('Required for new publications')}
				</Label>
			</div>
			<Button type="submit">{i18n._('Save language')}</Button>
		</Form>
	)
}
