import {
	useForm,
	getFormProps,
	getInputProps,
	getTextareaProps,
} from '@conform-to/react'
import { getZodConstraint, parseWithZod } from '@conform-to/zod/v4'
import { fromZonedTime } from 'date-fns-tz'
import { useEffect, useRef, useState } from 'react'
import {
	data,
	Form,
	Link,
	useActionData,
	useLoaderData,
	useNavigation,
} from 'react-router'
import { Field, ErrorList, TextareaField } from '#app/components/forms'
import { MDXEditorComponent } from '#app/components/mdx/editor.tsx'
import { Button } from '#app/components/ui/button'
import { Label } from '#app/components/ui/label'
import { StatusButton } from '#app/components/ui/status-button'
import { getHints, useHints } from '#app/utils/client-hints.tsx'
import { prisma } from '#app/utils/db.server'
import {
	warmFragmentsIndexPages,
	warmPublishedFragment,
} from '#app/utils/fragments.server.ts'
import { FRAGMENTS_POSTS_PER_PAGE } from '#app/utils/fragments.ts'
import { formatDateStringForPostDefault } from '#app/utils/mdx.ts'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import { invalidatePostCaches } from '#app/utils/preview-utils.server.ts'
import {
	assertLegacyPublicationWritesAllowed,
	assertPublicationV2CutoverReady,
} from '#app/utils/publication-cutover.server.ts'
import {
	cancelScheduledPublication,
	normalizeLocale,
	parseScheduleTime,
	PublicationConflictError,
	PublicationValidationError,
	publishPost,
	requiredLocalesFromPolicy,
	saveWorkingTranslation,
	unpublishPost,
} from '#app/utils/publication.server.ts'
import { redirectWithToast } from '#app/utils/toast.server.ts'
import { type Route } from './+types/edit.$id'
import {
	clearSubmittedDraft,
	draftRecoveryKey,
	DraftRecoveryFields,
	DraftRecoverySignedOut,
	useDraftRecovery,
} from './__draft-recovery'
import { ImagePicker, type PickedImage } from './__media-picker'
import { PostSchemaUpdate as PostSchema } from './__types'
import { useFileUploader } from './__useFileUploader'

const IMAGES_PAGE_SIZE = 12
const translationContent = {
	title: true,
	slug: true,
	content: true,
	description: true,
	previewTitle: true,
	previewDescription: true,
	previewImageId: true,
} as const
const translationFields = Object.keys(translationContent) as Array<
	keyof typeof translationContent
>

function sameTranslationContent(
	draft: Record<keyof typeof translationContent, string | null>,
	revision: Record<keyof typeof translationContent, string | null>,
) {
	return translationFields.every((field) => {
		const draftValue = draft[field] ?? ''
		const revisionValue = revision[field] ?? ''
		return field === 'title' || field === 'slug'
			? draftValue.trim() === revisionValue.trim()
			: draftValue === revisionValue
	})
}

type PostPreviewFields = {
	previewTitle: string | null
	previewDescription: string | null
	previewImageId: string | null
}

function publicationDateFormat(timeZone: string) {
	const options = { dateStyle: 'medium', timeStyle: 'long' } as const
	try {
		return new Intl.DateTimeFormat('en', { ...options, timeZone })
	} catch (error) {
		if (!(error instanceof RangeError)) throw error
		return new Intl.DateTimeFormat('en', { ...options, timeZone: 'UTC' })
	}
}

export async function loader({ params, request }: Route.LoaderArgs) {
	const userId = await requireUserWithRole(request, 'admin')
	const publicationMode = process.env.FRAGMENTS_PUBLICATION_V2 === 'true'
	if (publicationMode) {
		await assertPublicationV2CutoverReady()
	}

	const [post, images, admin] = await Promise.all([
		prisma.post.findUnique({
			where: { id: params.id },
		}),
		publicationMode
			? []
			: prisma.postImage.findMany({
					where: { deletedAt: null },
					select: {
						id: true,
						altText: true,
						title: true,
						s3Key: true,
					},
					orderBy: { createdAt: 'desc' },
					take: IMAGES_PAGE_SIZE,
				}),
		prisma.user.findFirst({
			where: { id: userId, roles: { some: { name: 'admin' } } },
			select: { id: true },
		}),
	])

	if (!post) throw new Response('Not found', { status: 404 })

	const postWithPreview = post as PostPreviewFields & {
		id: string
		title: string
		content: string
		description: string | null
		slug: string
		publishAt: Date | null
	}

	if (publicationMode) {
		const now = new Date()
		const release = {
			select: {
				entries: {
					select: {
						locale: true,
						revision: {
							select: { sourceVersion: true, ...translationContent },
						},
					},
				},
			},
		} as const
		const requestedLocale =
			normalizeLocale(
				new URL(request.url).searchParams.get('locale') || 'en',
			) || 'en'
		const [translations, languages, postLocales, scheduledEvent, activeEvent] =
			await Promise.all([
				prisma.postTranslation.findMany({ where: { postId: post.id } }),
				prisma.language.findMany({
					orderBy: { locale: 'asc' },
				}),
				prisma.postLocale.findMany({ where: { postId: post.id } }),
				post.archivedAt
					? null
					: prisma.postPublicationEvent.findFirst({
							where: {
								postId: post.id,
								canceledAt: null,
								effectiveAt: { gt: now },
							},
							orderBy: { effectiveAt: 'asc' },
							include: { release },
						}),
				post.archivedAt
					? null
					: prisma.postPublicationEvent.findFirst({
							where: {
								postId: post.id,
								canceledAt: null,
								effectiveAt: { lte: now },
							},
							orderBy: [
								{ effectiveAt: 'desc' },
								{ releaseId: 'asc' },
								{ createdAt: 'desc' },
								{ id: 'desc' },
							],
							include: { release },
						}),
			])
		const locale = languages.some(
			(language) =>
				language.enabled &&
				normalizeLocale(language.locale) === requestedLocale,
		)
			? requestedLocale
			: 'en'
		const translationsByLocale = new Map(
			translations.map((item) => [normalizeLocale(item.locale), item]),
		)
		const translation = translationsByLocale.get(locale) ?? null
		const englishDraft = translationsByLocale.get('en')
		const english = englishDraft ?? post
		const sourceEnglish =
			locale === 'en'
				? null
				: {
						title: english.title,
						content: english.content,
						saved: Boolean(englishDraft),
					}
		const requiredLocales = requiredLocalesFromPolicy(languages, postLocales)
		const optedIn = new Set(
			postLocales.map((item) => normalizeLocale(item.locale)),
		)
		const publishedRevisions = new Map(
			activeEvent?.release?.entries.map((entry) => [
				normalizeLocale(entry.locale),
				entry.revision,
			]),
		)
		const scheduledRevisions = new Map(
			scheduledEvent?.release?.entries.map((entry) => [
				normalizeLocale(entry.locale),
				entry.revision,
			]),
		)
		const postLanguages = languages
			.map((language) => {
				const code = normalizeLocale(language.locale)
				const draft = translationsByLocale.get(code)
				const published = publishedRevisions.get(code)
				const scheduled = scheduledRevisions.get(code)
				const latestRevision = scheduled ?? published
				const statuses: string[] = []
				if (published) statuses.push('Published')
				if (scheduled && scheduled.sourceVersion !== published?.sourceVersion)
					statuses.push('Scheduled')
				if (
					draft &&
					(!latestRevision || !sameTranslationContent(draft, latestRevision))
				) {
					statuses.push(statuses.length ? 'Draft changes' : 'Draft')
				}
				return {
					locale: code,
					label: language.label,
					direction:
						language.direction === 'rtl' ? ('rtl' as const) : ('ltr' as const),
					enabled: language.enabled,
					added: statuses.length > 0,
					published: Boolean(published),
					required: requiredLocales.includes(code),
					status: statuses.join(' · ') || 'No saved draft',
				}
			})
			.filter(
				(language) =>
					language.enabled || language.added || optedIn.has(language.locale),
			)
		const otherRequiredVersions = requiredLocales
			.filter((requiredLocale) => requiredLocale !== locale)
			.map((requiredLocale) => ({
				locale: requiredLocale,
				version: translationsByLocale.get(requiredLocale)?.version ?? 0,
			}))
		return {
			post: postWithPreview,
			userId,
			canUploadVideo: Boolean(admin),
			publicationMode: true as const,
			translation,
			postLanguages,
			sourceEnglish,
			locale,
			requiredLocales,
			otherRequiredVersions,
			archived: Boolean(post.archivedAt),
			scheduledEvent: scheduledEvent && {
				id: scheduledEvent.id,
				effectiveAt: scheduledEvent.effectiveAt,
			},
			activeEvent: activeEvent && {
				releaseId: activeEvent.releaseId,
				effectiveAt: activeEvent.effectiveAt,
			},
		}
	}

	return {
		post: postWithPreview,
		images,
		canUploadVideo: Boolean(admin),
		publicationMode: false as const,
	}
}

export async function action({ request, params }: Route.ActionArgs) {
	const userId = await requireUserWithRole(request, 'admin')
	if (process.env.FRAGMENTS_PUBLICATION_V2 === 'true') {
		await assertPublicationV2CutoverReady()
	}
	const formData = await request.formData()
	if (process.env.FRAGMENTS_PUBLICATION_V2 === 'true') {
		const intent = String(formData.get('intent') || 'save-draft')
		const locale = normalizeLocale(String(formData.get('locale') || 'en'))
		let savedVersion: number | undefined
		try {
			if (!locale) {
				throw new PublicationValidationError('Enter a valid locale.')
			}
			if (intent === 'cancel-schedule') {
				const eventId = String(formData.get('eventId') || '')
				const event = await prisma.postPublicationEvent.findUnique({
					where: { id: eventId },
				})
				if (!event || event.postId !== params.id) {
					throw new PublicationValidationError(
						'That scheduled publication does not belong to this post.',
					)
				}
				await cancelScheduledPublication(eventId)
				return redirectWithToast(
					`/admin/fragments/edit/${params.id}?locale=${encodeURIComponent(locale)}`,
					{
						title: 'Schedule canceled',
						description: 'The current public release was left unchanged.',
					},
				)
			}
			if (intent === 'unpublish') {
				await unpublishPost({ postId: params.id, createdById: userId })
				return redirectWithToast(
					`/admin/fragments/edit/${params.id}?locale=${encodeURIComponent(locale)}`,
					{
						title: 'Post unpublished',
						description:
							'The working translations remain available as a draft.',
					},
				)
			}

			const expectedVersion = Number(formData.get('version') || 0)
			const language = await prisma.language.findUnique({ where: { locale } })
			if (!language?.enabled)
				throw new PublicationValidationError(`Locale ${locale} is not enabled.`)
			await prisma.postLocale.upsert({
				where: { postId_locale: { postId: params.id, locale } },
				create: { postId: params.id, locale },
				update: {},
			})
			const saved = await saveWorkingTranslation({
				postId: params.id,
				locale,
				expectedVersion: Number.isInteger(expectedVersion)
					? expectedVersion
					: 0,
				data: {
					title: String(formData.get('title') || ''),
					slug: String(formData.get('slug') || ''),
					content: String(formData.get('content') || ''),
					description: String(formData.get('description') || '') || null,
					previewTitle: String(formData.get('previewTitle') || '') || null,
					previewDescription:
						String(formData.get('previewDescription') || '') || null,
					previewImageId: String(formData.get('previewImageId') || '') || null,
				},
			})
			savedVersion = saved?.version

			if (intent === 'publish' || intent === 'schedule') {
				const expectedVersions = Object.fromEntries(
					Array.from(formData.entries())
						.filter(([field]) => field.startsWith('requiredVersion:'))
						.map(([field, value]) => [
							field.slice('requiredVersion:'.length),
							Number(value),
						]),
				)
				expectedVersions[locale] = saved?.version ?? expectedVersion + 1
				const effectiveAt =
					intent === 'schedule'
						? parseScheduleTime(
								String(formData.get('publishAt') || ''),
								getHints(request).timeZone,
							)
						: undefined
				await publishPost({
					postId: params.id,
					createdById: userId,
					effectiveAt,
					locales: [locale],
					expectedVersions,
				})
				return redirectWithToast('/admin/fragments', {
					title: intent === 'schedule' ? 'Post scheduled' : 'Post published',
					description:
						'The selected translations are now part of the publication snapshot.',
				})
			}
			return data({
				success: 'Draft saved.',
				version: saved?.version ?? expectedVersion + 1,
				locale,
			})
		} catch (error) {
			const message =
				error instanceof PublicationConflictError
					? 'A newer translation was saved. Reload this page to recover your edits and review the latest version.'
					: error instanceof Error
						? error.message
						: 'Could not save the post.'
			const status = error instanceof PublicationConflictError ? 409 : 400
			return data({ error: message, version: savedVersion, locale }, { status })
		}
	}
	await assertLegacyPublicationWritesAllowed()
	const { timeZone } = getHints(request)

	const submission = await parseWithZod(formData, {
		schema: PostSchema,
		async: true,
	})

	if (submission.status !== 'success') {
		return data(
			{ result: submission.reply() },
			{ status: submission.status === 'error' ? 400 : 200 },
		)
	}
	const postId = request.url.split('edit/')[1]
	const existingPost = postId
		? await prisma.post.findFirst({
				where: { id: postId },
			})
		: undefined

	const {
		title,
		content,
		description,
		publishAt,
		slug,
		previewTitle,
		previewDescription,
		previewImageId,
	} = submission.value
	const publishAtWithTimezone = publishAt
		? fromZonedTime(publishAt, timeZone)
		: null

	const published = publishAtWithTimezone ?? existingPost?.publishAt ?? null
	const normalizedPreviewTitle = previewTitle?.trim() ?? null
	const normalizedPreviewDescription = previewDescription?.trim() ?? null
	const normalizedPreviewImageId = previewImageId?.trim() ?? null

	try {
		await prisma.post.update({
			where: { id: params.id },
			data: {
				title,
				content,
				description,
				slug,
				publishAt: published,
				previewTitle: normalizedPreviewTitle,
				previewDescription: normalizedPreviewDescription,
				previewImageId: normalizedPreviewImageId,
			},
		} as any)

		// Invalidate caches related to this post (old content and new content URLs)
		await invalidatePostCaches(
			existingPost?.content ?? undefined,
			content,
			existingPost?.title ?? undefined,
			title,
			existingPost?.slug ?? undefined,
			slug,
		)
		// Warm the exact public fragment payload cache when the post is publishable.
		void warmPublishedFragment(slug)
		void warmFragmentsIndexPages({ top: FRAGMENTS_POSTS_PER_PAGE })

		return redirectWithToast('/admin/fragments', {
			title: 'Post updated',
			description: `Post "${title}" updated successfully.`,
		})
	} catch {
		return data(
			{ result: submission.reply({ formErrors: ['Failed to update post'] }) },
			{ status: 500 },
		)
	}
}
export default function EditPost() {
	const loaderData = useLoaderData<typeof loader>()
	if (loaderData.publicationMode)
		return (
			<V2EditPost
				key={draftRecoveryKey(
					loaderData.userId,
					loaderData.post.id,
					loaderData.locale,
				)}
				{...loaderData}
			/>
		)
	return <LegacyEditPost {...loaderData} />
}

export async function clientAction({
	request,
	serverAction,
}: Route.ClientActionArgs) {
	const form = await request.clone().formData()
	try {
		const result = await serverAction()
		const revision = form.get('_draftRevision')
		if (typeof revision === 'string' && result && 'version' in result) {
			if ('success' in result) clearSubmittedDraft(form)
			return { ...result, revision }
		}
		return result
	} catch (error) {
		if (
			form.has('_draftKey') &&
			error instanceof TypeError &&
			!request.signal.aborted
		) {
			return data(
				{
					error:
						'The connection failed before the save was confirmed. Your changes are still in this editor.',
					locale: form.get('locale'),
				},
				{ status: 503 },
			)
		}
		const location =
			error instanceof Response ? error.headers.get('Location') : null
		// Publish and schedule reach the index after persisting the draft.
		if (location === '/admin/fragments') clearSubmittedDraft(form)
		throw error
	}
}

function V2EditPost({
	post,
	userId,
	translation,
	canUploadVideo,
	postLanguages,
	sourceEnglish,
	locale,
	requiredLocales,
	otherRequiredVersions,
	archived,
	scheduledEvent,
	activeEvent,
}: Extract<Awaited<ReturnType<typeof loader>>, { publicationMode: true }>) {
	const result = useActionData<typeof clientAction>() as
		| {
				error?: string
				success?: string
				version?: number
				locale?: string
				revision?: string
		  }
		| undefined
	const actionData = result?.locale === locale ? result : undefined
	const navigation = useNavigation()
	const isPending =
		navigation.state !== 'idle' && navigation.formMethod === 'POST'
	const { timeZone } = useHints()
	const handleImageUpload = useFileUploader({
		path: '/admin/fragments/images/create',
	})
	const handleVideoUpload = useFileUploader({
		path: '/admin/fragments/videos/create',
		mediaType: 'video',
	})
	const [isMediaUploading, setIsMediaUploading] = useState(false)
	const [previewImage, setPreviewImage] = useState<PickedImage | null>(null)
	const value = (field: string, fallback = '') => {
		const translated = translation?.[field as keyof typeof translation]
		if (translation && translated === null) return fallback
		if (typeof translated === 'string') return translated
		if (locale === 'en' && field in post)
			return String(post[field as keyof typeof post] ?? fallback)
		return fallback
	}
	const draft = useDraftRecovery(
		draftRecoveryKey(userId, post.id, locale),
		{
			title: value('title'),
			slug: value('slug'),
			content: value('content'),
			description: value('description'),
			previewTitle: value('previewTitle'),
			previewDescription: value('previewDescription'),
			previewImageId: value('previewImageId'),
			publishAt: '',
		},
		translation?.version ?? 0,
		isMediaUploading,
	)
	const { acceptVersion } = draft
	useEffect(() => {
		if (
			actionData?.locale !== locale ||
			!actionData.version ||
			actionData.revision === undefined
		)
			return
		acceptVersion(
			actionData.version,
			actionData.revision,
			Boolean(actionData.success),
		)
	}, [acceptVersion, actionData, locale])
	if (draft.loggedOut) return <DraftRecoverySignedOut />

	const selectedImage =
		previewImage?.id === draft.values.previewImageId ? previewImage : null
	const dateFormat = publicationDateFormat(timeZone)
	const currentLanguage = postLanguages.find(
		(language) => language.locale === locale,
	)
	const languageLabel = currentLanguage?.label ?? 'English'
	const direction = currentLanguage?.direction ?? 'ltr'
	const requiresOtherDrafts = postLanguages.some(
		(language) =>
			language.required &&
			language.locale !== locale &&
			(requiredLocales.includes(locale) || !language.published),
	)
	return (
		<div className="min-h-screen bg-background">
			<div
				className={`container mx-auto space-y-8 p-6 ${sourceEnglish ? 'max-w-6xl' : 'max-w-4xl'}`}
			>
				<div className="space-y-2">
					<h1 className="text-3xl font-bold">
						Edit Post{' '}
						<span className="text-muted-foreground">· {languageLabel}</span>
					</h1>
					<p className="text-muted-foreground">
						Saving a draft leaves the public version unchanged.
						{currentLanguage &&
						!currentLanguage.added &&
						!currentLanguage.required
							? ` Saving your first draft adds ${languageLabel} to this post.`
							: null}
					</p>
					<p className="text-sm">
						{archived ? (
							'Post archived'
						) : activeEvent?.releaseId ? (
							<>
								Post published{' '}
								<time dateTime={activeEvent.effectiveAt.toISOString()}>
									{dateFormat.format(activeEvent.effectiveAt)}
								</time>
							</>
						) : activeEvent ? (
							'Post unpublished'
						) : (
							'Post draft'
						)}
					</p>
					{scheduledEvent ? (
						<p className="text-sm">
							Post scheduled for{' '}
							<time dateTime={scheduledEvent.effectiveAt.toISOString()}>
								{dateFormat.format(scheduledEvent.effectiveAt)}
							</time>
						</p>
					) : null}
					<Button asChild variant="outline" className="min-h-11">
						<a href="#post-languages">Languages</a>
					</Button>
				</div>
				<Form
					method="post"
					className="space-y-6"
					onSubmit={draft.rememberSubmission}
				>
					<fieldset disabled={isPending} className="min-w-0 space-y-6">
						<input type="hidden" name="locale" value={locale} />
						<input type="hidden" name="version" value={draft.version} />
						{otherRequiredVersions.map(({ locale, version }) => (
							<input
								key={locale}
								type="hidden"
								name={`requiredVersion:${locale}`}
								value={version}
							/>
						))}
						<DraftRecoveryFields draft={draft} />
						<input
							type="hidden"
							name="eventId"
							value={scheduledEvent?.id ?? ''}
						/>
						<div
							className={
								sourceEnglish
									? 'grid min-w-0 items-start gap-6 lg:has-[>details[open]]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'
									: undefined
							}
						>
							{sourceEnglish ? (
								<details
									className="min-w-0 rounded-lg border px-4"
									lang="en"
									dir="ltr"
								>
									<summary className="cursor-pointer py-3 font-medium">
										English source
									</summary>
									<div
										className="max-h-[50vh] space-y-3 overflow-y-auto pb-4 lg:max-h-[70vh]"
										tabIndex={0}
										role="region"
										aria-label={
											sourceEnglish.saved
												? 'Saved English draft'
												: 'Original English post'
										}
									>
										<p className="text-sm text-muted-foreground">
											{sourceEnglish.saved
												? 'Saved English draft'
												: 'Original English post'}
										</p>
										<p className="break-words font-medium">
											{sourceEnglish.title}
										</p>
										<p className="whitespace-pre-wrap break-words text-sm">
											{sourceEnglish.content || 'No English content yet.'}
										</p>
									</div>
								</details>
							) : null}
							<div className="min-w-0 space-y-6">
								<Field
									labelProps={{ htmlFor: 'v2-title', children: 'Title' }}
									inputProps={{
										id: 'v2-title',
										className: 'h-11',
										lang: locale,
										dir: direction,
										...draft.field('title'),
									}}
								/>
								<div className="space-y-3">
									<Label className="block" htmlFor="v2-content">
										Content
									</Label>
									<div className="rounded-lg border border-input bg-background shadow-sm">
										<MDXEditorComponent
											textareaId="v2-content"
											contentLanguage={locale}
											contentDirection={direction}
											imageUploadHandler={handleImageUpload}
											videoLanguage={locale}
											videoUploadHandler={
												canUploadVideo ? handleVideoUpload : undefined
											}
											onUploadingChange={setIsMediaUploading}
											videoRecovery={{
												value: draft.pendingVideo,
												onChange: draft.setPendingVideo,
												onInsert: draft.insertPendingVideo,
											}}
											markdown={draft.values.content}
											onChange={(content) => draft.setField('content', content)}
											className="min-h-[500px]"
										/>
									</div>
									<input
										type="hidden"
										name="content"
										value={draft.values.content}
									/>
								</div>
							</div>
						</div>
						<details className="rounded-lg border px-4">
							<summary className="cursor-pointer py-3 font-medium">
								Details and sharing
							</summary>
							<div className="space-y-5 pb-4 pt-1">
								<Field
									labelProps={{
										htmlFor: 'v2-description',
										children: 'Description',
									}}
									inputProps={{
										id: 'v2-description',
										...draft.field('description'),
									}}
								/>
								<Field
									labelProps={{ htmlFor: 'v2-slug', children: 'Slug' }}
									inputProps={{
										id: 'v2-slug',
										...draft.field('slug'),
									}}
								/>
								<Field
									labelProps={{
										htmlFor: 'v2-preview-title',
										children: 'Link preview title (optional)',
									}}
									inputProps={{
										id: 'v2-preview-title',
										...draft.field('previewTitle'),
									}}
								/>
								<TextareaField
									labelProps={{
										htmlFor: 'v2-preview-description',
										children: 'Link preview description (optional)',
									}}
									textareaProps={{
										id: 'v2-preview-description',
										...draft.field('previewDescription'),
									}}
								/>
								<div className="space-y-2">
									<p className="text-sm font-medium">
										Preview image (optional)
									</p>
									<input
										type="hidden"
										name="previewImageId"
										value={draft.values.previewImageId}
									/>
									{selectedImage ? (
										<div className="flex items-center gap-3">
											<img
												src={selectedImage.url}
												alt={selectedImage.altText ?? ''}
												className="h-16 w-16 rounded object-cover"
											/>
											<span className="min-w-0 truncate text-sm">
												{selectedImage.title ?? selectedImage.id}
											</span>
										</div>
									) : (
										<p className="text-sm text-muted-foreground">
											{draft.values.previewImageId
												? `Selected image: ${draft.values.previewImageId}`
												: 'No preview image selected.'}
										</p>
									)}
									<ImagePicker
										onSelect={(image) => {
											setPreviewImage(image)
											draft.setField('previewImageId', image.id)
										}}
										triggerLabel={
											draft.values.previewImageId
												? 'Change preview image'
												: 'Choose preview image'
										}
									/>
									{draft.values.previewImageId ? (
										<Button
											type="button"
											variant="outline"
											className="h-11"
											onClick={() => {
												setPreviewImage(null)
												draft.setField('previewImageId', '')
											}}
										>
											Remove preview image
										</Button>
									) : null}
								</div>
							</div>
						</details>
						<p id="publication-scope" className="text-sm text-muted-foreground">
							{archived
								? 'This archived post is available for editing drafts.'
								: requiresOtherDrafts
									? requiredLocales.includes(locale)
										? 'Publishing or scheduling releases all required languages together, using the saved drafts for the other required languages.'
										: 'Publishing or scheduling this translation also includes saved drafts for required languages that aren’t published yet.'
									: `Publishing or scheduling updates ${languageLabel}. Other languages keep their published versions.`}
							{scheduledEvent
								? ' Publishing now or scheduling again replaces the current schedule for this post.'
								: null}
						</p>
						{archived ? null : (
							<Field
								labelProps={{
									htmlFor: 'v2-publish-at',
									children: scheduledEvent
										? 'New schedule date (your local time)'
										: 'Schedule date (your local time)',
								}}
								inputProps={{
									id: 'v2-publish-at',
									type: 'datetime-local',
									className: 'h-11 min-w-0',
									...draft.field('publishAt'),
								}}
							/>
						)}
						{actionData?.error ? (
							<p className="text-sm text-destructive">{actionData.error}</p>
						) : null}
						{draft.revision || actionData?.success ? (
							<p className="text-sm text-muted-foreground" role="status">
								{draft.revision ? 'Unsaved changes' : actionData?.success}
							</p>
						) : null}
						<div className="sticky bottom-0 z-10 -mx-6 flex flex-wrap gap-3 border-t bg-background/95 px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur sm:static sm:m-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
							<StatusButton
								name="intent"
								value="save-draft"
								type="submit"
								className="h-11"
								status={isPending ? 'pending' : 'idle'}
								disabled={isPending || draft.isMediaUploading || draft.stale}
							>
								Save draft
							</StatusButton>
							{archived ? null : (
								<>
									<Button
										name="intent"
										value="publish"
										type="submit"
										className="h-11"
										aria-describedby="publication-scope"
										disabled={
											isPending || draft.isMediaUploading || draft.stale
										}
									>
										Publish now
									</Button>
									<Button
										name="intent"
										value="schedule"
										type="submit"
										className="h-11"
										aria-describedby="publication-scope"
										disabled={
											isPending || draft.isMediaUploading || draft.stale
										}
									>
										Schedule
									</Button>
								</>
							)}
							{scheduledEvent ? (
								<Button
									name="intent"
									value="cancel-schedule"
									type="submit"
									className="h-11"
									variant="outline"
									disabled={isPending || draft.isMediaUploading}
								>
									Cancel post schedule
								</Button>
							) : null}
							{activeEvent?.releaseId ? (
								<Button
									name="intent"
									value="unpublish"
									type="submit"
									className="h-11"
									variant="outline"
									disabled={isPending || draft.isMediaUploading}
								>
									Unpublish post
								</Button>
							) : null}
						</div>
					</fieldset>
				</Form>
				<section
					id="post-languages"
					aria-labelledby="post-languages-heading"
					className="scroll-mt-4 space-y-3 rounded-lg border p-4"
				>
					<h2 id="post-languages-heading" className="text-xl font-semibold">
						Languages
					</h2>
					<p className="text-sm text-muted-foreground">
						Statuses reflect saved drafts and releases.
					</p>
					<ul className="divide-y">
						{postLanguages.map((language) => {
							const editing = language.locale === locale
							return (
								<li
									key={language.locale}
									className="flex flex-wrap items-center justify-between gap-2 py-3"
								>
									<div className="min-w-0 break-words">
										<p className="font-medium">
											{language.label}{' '}
											<span className="text-muted-foreground">
												({language.locale})
											</span>
										</p>
										<p className="text-sm text-muted-foreground">
											{language.required ? 'Required' : 'Optional'} ·{' '}
											{language.status}
											{language.enabled ? null : ' · Disabled in settings'}
										</p>
									</div>
									{editing ? (
										<span className="text-sm">Editing</span>
									) : language.enabled ? (
										isPending ? (
											<Button variant="outline" className="min-h-11" disabled>
												{language.added ? 'Edit' : 'Add'} {language.label}
											</Button>
										) : (
											<Button asChild variant="outline" className="min-h-11">
												<Link
													to={`?locale=${encodeURIComponent(language.locale)}`}
												>
													{language.added ? 'Edit' : 'Add'} {language.label}
												</Link>
											</Button>
										)
									) : null}
								</li>
							)
						})}
					</ul>
				</section>
			</div>
		</div>
	)
}

function LegacyEditPost({
	post,
	images,
	canUploadVideo,
}: Extract<Awaited<ReturnType<typeof loader>>, { publicationMode: false }>) {
	const actionData = useActionData<typeof action>()
	const navigation = useNavigation()
	const isPending = navigation.state === 'submitting'
	const { timeZone } = useHints()
	const handleImageUpload = useFileUploader({
		path: '/admin/fragments/images/create',
	})
	const handleVideoUpload = useFileUploader({
		path: '/admin/fragments/videos/create',
		mediaType: 'video',
	})
	const [isMediaUploading, setIsMediaUploading] = useState(false)

	const [form, fields] = useForm({
		id: 'edit-post-form',
		constraint: getZodConstraint(PostSchema),
		lastResult:
			actionData && 'result' in actionData ? actionData.result : undefined,
		onValidate({ formData }) {
			return parseWithZod(formData, { schema: PostSchema })
		},
		shouldRevalidate: 'onBlur',
		defaultValue: {
			title: post.title,
			content: post.content,
			description: post.description,
			slug: post.slug,
			previewTitle: post.previewTitle ?? '',
			previewDescription: post.previewDescription ?? '',
			previewImageId: post.previewImageId ?? '',
			publishAt: post.publishAt
				? formatDateStringForPostDefault(
						// ensure if rendered on server that the date is in client TZ
						new Date(post.publishAt.toLocaleString('en', { timeZone })),
					)
				: null,
		},
	})

	const [content, setContent] = useState(post.content)
	const [showDateField, setShowDateField] = useState(false)
	const contentRef = useRef<HTMLTextAreaElement>(null)

	// Sync editor value with the hidden textarea
	useEffect(() => {
		if (contentRef.current) {
			contentRef.current.value = content
			contentRef.current.dispatchEvent(new Event('change'))
		}
	}, [content])

	return (
		<div className="min-h-screen bg-background">
			<div className="container mx-auto max-w-4xl space-y-8 p-6">
				<div className="space-y-2">
					<h1 className="text-3xl font-bold">Edit Post</h1>
					<p className="text-muted-foreground">
						Update your blog post or fragment
					</p>
				</div>

				<Form method="post" {...getFormProps(form)} className="space-y-8">
					<Field
						labelProps={{
							htmlFor: fields.title.id,
							children: 'Title',
						}}
						inputProps={{
							...getInputProps(fields.title, { type: 'text' }),
						}}
						errors={fields.title.errors}
					/>
					<Field
						labelProps={{
							htmlFor: fields.description.id,
							children: 'Description',
						}}
						inputProps={{
							...getInputProps(fields.description, { type: 'text' }),
						}}
						errors={fields.description.errors}
					/>
					<Field
						labelProps={{
							htmlFor: fields.previewTitle.id,
							children: 'Link preview title (optional)',
						}}
						inputProps={{
							...getInputProps(fields.previewTitle, { type: 'text' }),
						}}
						errors={fields.previewTitle.errors}
					/>
					<TextareaField
						labelProps={{
							htmlFor: fields.previewDescription.id,
							children: 'Link preview description (optional)',
						}}
						textareaProps={getTextareaProps(fields.previewDescription)}
						errors={fields.previewDescription.errors}
					/>
					<div>
						<Field
							labelProps={{
								htmlFor: fields.previewImageId.id,
								children: 'Link preview image ID (optional)',
							}}
							inputProps={{
								...getInputProps(fields.previewImageId, { type: 'text' }),
								list: 'preview-image-options-edit',
							}}
							errors={fields.previewImageId.errors}
						/>
						<datalist id="preview-image-options-edit">
							{images.map((image) => (
								<option key={image.id} value={image.id}>
									{image.title ?? image.id}
								</option>
							))}
						</datalist>
					</div>
					<Field
						labelProps={{
							htmlFor: fields.slug.id,
							children: 'Slug',
						}}
						inputProps={{
							...getInputProps(fields.slug, { type: 'text' }),
						}}
						errors={fields.slug.errors}
					/>
					{post.publishAt && !showDateField && (
						<Button
							variant="outline"
							type="button"
							onClick={() => setShowDateField(true)}
						>
							Post is published. Edit the publish date?
						</Button>
					)}
					{(showDateField || !post.publishAt) && (
						<Field
							labelProps={{
								htmlFor: fields.publishAt.id,
								children: 'Update publish date',
							}}
							inputProps={{
								...getInputProps(fields.publishAt, { type: 'datetime-local' }),
							}}
							errors={fields.publishAt.errors}
						/>
					)}

					<div className="space-y-3">
						<label className="block text-sm font-medium">Content</label>
						<div className="rounded-lg border border-input bg-background shadow-sm">
							<MDXEditorComponent
								imageUploadHandler={handleImageUpload}
								videoUploadHandler={
									canUploadVideo ? handleVideoUpload : undefined
								}
								onUploadingChange={setIsMediaUploading}
								markdown={content}
								onChange={setContent}
								diffSource={post.content}
								className="min-h-[500px]"
							/>
						</div>
						<textarea
							ref={contentRef}
							{...getTextareaProps(fields.content)}
							className="hidden"
						/>
						{fields.content.errors ? (
							<div className="text-sm text-destructive">
								{fields.content.errors}
							</div>
						) : null}
					</div>

					<ErrorList errors={form.errors} id={form.errorId} />

					<div className="flex gap-4">
						<StatusButton
							type="submit"
							status={isPending ? 'pending' : (form.status ?? 'idle')}
							disabled={isPending || isMediaUploading}
							className="w-full"
						>
							Save Changes
						</StatusButton>
					</div>
				</Form>
			</div>
		</div>
	)
}
