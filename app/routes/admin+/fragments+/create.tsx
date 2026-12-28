import { createHash } from 'node:crypto'
import {
	useForm,
	getFormProps,
	getInputProps,
	getTextareaProps,
} from '@conform-to/react'
import { getZodConstraint, parseWithZod } from '@conform-to/zod/v4'
import { Prisma } from '@prisma/client'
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
import { Notifications } from '#app/components/toaster.tsx'
import { Button } from '#app/components/ui/button'
import { Label } from '#app/components/ui/label'
import { StatusButton } from '#app/components/ui/status-button'
import { i18n } from '#app/i18n/index.ts'
import { getHints } from '#app/utils/client-hints.tsx'
import { prisma } from '#app/utils/db.server'
import {
	warmFragmentsIndexPages,
	warmPublishedFragment,
} from '#app/utils/fragments.server.ts'
import { FRAGMENTS_POSTS_PER_PAGE } from '#app/utils/fragments.ts'
import { makePostSlug } from '#app/utils/mdx.ts'
import { requireUserWithRole } from '#app/utils/permissions.server.ts'
import {
	assertLegacyPublicationWritesAllowed,
	assertPublicationV2CutoverReady,
} from '#app/utils/publication-cutover.server.ts'
import { getScheduleInstants } from '#app/utils/publication-time.ts'
import {
	assertPublicationSlugAvailable,
	normalizeLocale,
	parseScheduleTime,
	PublicationConflictError,
	PublicationValidationError,
	publishPost,
} from '#app/utils/publication.server.ts'
import { type SEOHandle } from '#app/utils/seo.ts'
import { redirectWithToast } from '#app/utils/toast.server.ts'
import { type Route } from './+types/create'
import {
	clearSubmittedDraft,
	draftRecoveryKey,
	DraftRecoveryFields,
	DraftRecoverySignedOut,
	useDraftRecovery,
} from './__draft-recovery'
import { ImagePicker, type PickedImage } from './__media-picker'
import { PostSchemaCreate as PostSchema, postFormError } from './__types'
import { useFileUploader } from './__useFileUploader'

const IMAGES_PAGE_SIZE = 12

export const handle: SEOHandle & { Notifications: typeof Notifications } = {
	Notifications,
	getSitemapEntries: () => null,
}

export async function loader({ request }: Route.LoaderArgs) {
	const userId = await requireUserWithRole(request, 'admin')
	const publicationMode = process.env.FRAGMENTS_PUBLICATION_V2 === 'true'
	if (publicationMode) {
		await assertPublicationV2CutoverReady()
		return {
			userId,
			canUploadVideo: true,
			publicationMode: true as const,
			creationKey: crypto.randomUUID(),
		}
	}
	const [images, admin] = await Promise.all([
		prisma.postImage.findMany({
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

	return {
		images,
		userId,
		canUploadVideo: Boolean(admin),
		publicationMode: false as const,
	}
}

function readEditorValues(formData: FormData) {
	const value = (name: string) => String(formData.get(name) ?? '')
	const locale = normalizeLocale(value('locale') || 'en') || 'en'
	return {
		locale,
		title: value('title'),
		slug: value('slug'),
		content: value('content'),
		description: value('description') || null,
		previewTitle: value('previewTitle') || null,
		previewDescription: value('previewDescription') || null,
		previewImageId: value('previewImageId') || null,
		publishAt: value('publishAt'),
	}
}

async function createPublicationDraft({
	authorId,
	postId,
	values,
}: {
	authorId: string
	postId: string
	values: ReturnType<typeof readEditorValues>
}) {
	const working = {
		title: values.title,
		slug:
			makePostSlug(values.title, values.slug.trim()) ||
			`draft-${postId.slice(-32)}`,
		content: values.content,
		description: values.description,
		previewTitle: values.previewTitle,
		previewDescription: values.previewDescription,
		previewImageId: values.previewImageId,
	}
	const include = { translations: { where: { locale: values.locale } } }
	const findPost = () =>
		prisma.post.findUnique({ where: { id: postId }, include })
	let post = await findPost()
	if (!post) {
		try {
			post = await prisma.$transaction(async (tx) => {
				await assertPublicationSlugAvailable(tx, {
					locale: values.locale,
					slug: working.slug,
					postId,
				})
				return tx.post.create({
					data: {
						id: postId,
						...working,
						// The legacy row needs a slug independently of the public URL.
						slug: `draft-${postId.slice(-32)}`,
						title: values.title.trim() || 'Untitled draft',
						authorId,
						locales: { create: { locale: values.locale } },
						translations: { create: { ...working, locale: values.locale } },
					},
					include,
				})
			})
		} catch (error) {
			// A concurrent request may have committed the same draft.
			post = await findPost()
			if (!post) {
				if (
					error instanceof Prisma.PrismaClientKnownRequestError &&
					error.code === 'P2002' &&
					Array.isArray(error.meta?.target) &&
					error.meta.target.includes('slug')
				) {
					throw new PublicationValidationError(
						i18n._(
							'Another post already uses this slug. Choose a different slug in Details and sharing.',
						),
					)
				}
				throw error
			}
		}
	}
	const translation = post.translations[0]
	return (
		post.authorId === authorId &&
		!post.archivedAt &&
		translation?.version === 1 &&
		Object.entries(working).every(
			([field, value]) => translation[field as keyof typeof working] === value,
		)
	)
}

export async function action({ request }: Route.ActionArgs) {
	const authorId = await requireUserWithRole(request, 'admin')
	if (process.env.FRAGMENTS_PUBLICATION_V2 === 'true') {
		await assertPublicationV2CutoverReady()
	}
	const formData = await request.formData()
	if (process.env.FRAGMENTS_PUBLICATION_V2 === 'true') {
		// Every post starts with the site's canonical English translation. Other
		// locales are opted in from the editor once the stable post exists.
		const values = { ...readEditorValues(formData), locale: 'en' }
		const intent = String(formData.get('intent') || 'save-draft')
		const creationKey = String(formData.get('_creationKey') ?? '')
		if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(creationKey)) {
			return data(
				{
					error: i18n._('Reload the editor before trying to create this post.'),
				},
				{ status: 400 },
			)
		}
		const receipt = createHash('sha256')
			.update(JSON.stringify([authorId, creationKey.toLowerCase()]))
			.digest('hex')
		const postId = `create-${receipt}`
		const eventId = `create-publication-${receipt}`
		const editUrl = `/admin/fragments/edit/${postId}`
		let draftSaved = false
		try {
			const matches = await createPublicationDraft({ authorId, postId, values })
			if (!matches) {
				return data(
					{
						error: i18n._(
							'This creation request already saved a different version. Copy any changes you want to keep before opening the saved draft.',
						),
						editUrl,
					},
					{ status: 409 },
				)
			}
			draftSaved = true
			const publication = await prisma.postPublicationEvent.findUnique({
				where: { id: eventId },
			})
			const { timeZone } = getHints(request)
			if (publication) {
				const scheduled = publication.effectiveAt > publication.createdAt
				const [instant, duplicate] =
					intent === 'schedule'
						? getScheduleInstants(values.publishAt, timeZone)
						: []
				const matches = scheduled
					? !duplicate &&
						instant?.getTime() === publication.effectiveAt.getTime()
					: intent === 'publish'
				if (!matches) {
					throw new PublicationConflictError(
						i18n._(
							'This creation request already saved a different publication. Open the saved post to change its publication.',
						),
					)
				}
				return redirectWithToast('/admin/fragments', {
					title: i18n._('Publication already saved'),
					description: i18n._(
						'Open the post to make further publication changes.',
					),
				})
			}
			if (intent === 'publish' || intent === 'schedule') {
				const requestedAt = new Date()
				const effectiveAt =
					intent === 'schedule'
						? parseScheduleTime(values.publishAt, timeZone, requestedAt)
						: undefined
				await publishPost({
					postId,
					creationReceipt: { id: eventId, requestedAt },
					createdById: authorId,
					effectiveAt,
					locales: [values.locale],
					expectedVersions: { [values.locale]: 1 },
				})
				return redirectWithToast('/admin/fragments', {
					title:
						intent === 'schedule'
							? i18n._('Post scheduled')
							: i18n._('Post published'),
					description: i18n._('Post "{title}" is ready.', {
						title: values.title || i18n._('Untitled draft'),
					}),
				})
			}
			return redirectWithToast(editUrl, {
				title: i18n._('Draft saved'),
				description: i18n._('Continue editing the working draft.'),
			})
		} catch (error) {
			if (error instanceof PublicationConflictError) {
				return data({ error: error.message, editUrl }, { status: 409 })
			}
			if (draftSaved) {
				return redirectWithToast(editUrl, {
					title: i18n._('Draft created'),
					description:
						error instanceof PublicationValidationError
							? error.message
							: i18n._(
									'The draft was saved, but publishing failed. Please try again.',
								),
				})
			}
			if (error instanceof PublicationValidationError) {
				return data({ error: error.message }, { status: 409 })
			}
			return data({ error: i18n._('Failed to create post') }, { status: 500 })
		}
	}
	await assertLegacyPublicationWritesAllowed()
	const { timeZone } = getHints(request)

	const submission = await parseWithZod(formData, {
		schema: PostSchema,
		error: postFormError,
		async: true,
	})

	if (submission.status !== 'success') {
		return data(
			{ result: submission.reply() },
			{ status: submission.status === 'error' ? 400 : 200 },
		)
	}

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
	const normalizedPreviewTitle = previewTitle?.trim() ?? null
	const normalizedPreviewDescription = previewDescription?.trim() ?? null
	const normalizedPreviewImageId = previewImageId?.trim() ?? null
	const resolvedSlug = makePostSlug(title, slug)

	try {
		await prisma.post.create({
			data: {
				title,
				content,
				description,
				slug: resolvedSlug,
				publishAt: publishAtWithTimezone,
				authorId,
				previewTitle: normalizedPreviewTitle,
				previewDescription: normalizedPreviewDescription,
				previewImageId: normalizedPreviewImageId,
			},
		} as any)

		// Warm the exact public fragment payload cache when the post is publishable.
		void warmPublishedFragment(resolvedSlug)
		void warmFragmentsIndexPages({ top: FRAGMENTS_POSTS_PER_PAGE })

		return redirectWithToast('/admin/fragments', {
			title: i18n._('Post created'),
			description: i18n._('Post "{title}" created successfully.', { title }),
		})
	} catch {
		return data(
			{
				result: submission.reply({
					formErrors: [i18n._('Failed to create post')],
				}),
			},
			{ status: 500 },
		)
	}
}

export default function NewPost() {
	const loaderData = useLoaderData<typeof loader>()
	if (loaderData.publicationMode)
		return <V2NewPost key={loaderData.userId} {...loaderData} />
	return <LegacyNewPost {...loaderData} />
}

export async function clientAction({
	request,
	serverAction,
}: Route.ClientActionArgs) {
	const form = await request.clone().formData()
	try {
		return await serverAction()
	} catch (error) {
		if (
			form.has('_draftKey') &&
			error instanceof TypeError &&
			!request.signal.aborted
		) {
			return data(
				{
					error: i18n._(
						'The connection failed before the save was confirmed. Your changes are still in this editor.',
					),
				},
				{ status: 503 },
			)
		}
		const location =
			error instanceof Response ? error.headers.get('Location') : null
		// These destinations are returned only after the V2 draft was created.
		if (location && /^\/admin\/fragments(?:\/edit\/[^/?#]+)?$/.test(location)) {
			clearSubmittedDraft(form)
		}
		throw error
	}
}

function V2NewPost({
	canUploadVideo,
	userId,
	creationKey,
}: Extract<Awaited<ReturnType<typeof loader>>, { publicationMode: true }>) {
	const navigation = useNavigation()
	const isPending =
		navigation.state !== 'idle' && navigation.formMethod === 'POST'
	const actionData = useActionData<typeof action>() as
		| { error?: string; editUrl?: string }
		| undefined
	const handleImageUpload = useFileUploader({
		path: '/admin/fragments/images/create',
	})
	const handleVideoUpload = useFileUploader({
		path: '/admin/fragments/videos/create',
		mediaType: 'video',
	})
	const [isMediaUploading, setIsMediaUploading] = useState(false)
	const [previewImage, setPreviewImage] = useState<PickedImage | null>(null)
	const draft = useDraftRecovery(
		draftRecoveryKey(userId),
		{
			title: '',
			slug: '',
			content: '',
			description: '',
			previewTitle: '',
			previewDescription: '',
			previewImageId: '',
			publishAt: '',
		},
		0,
		isMediaUploading,
		creationKey,
	)
	if (draft.loggedOut) return <DraftRecoverySignedOut />

	const selectedImage =
		previewImage?.id === draft.values.previewImageId ? previewImage : null
	return (
		<div className="min-h-screen bg-background">
			<div className="container mx-auto max-w-4xl space-y-8 p-6">
				<div className="space-y-2">
					<h1 className="text-3xl font-bold">{i18n._('New Post')}</h1>
					<p className="text-muted-foreground">
						{i18n._(
							'Draft the post first, then publish or schedule it when its translations are ready.',
						)}
					</p>
				</div>
				<Form
					method="post"
					className="space-y-6"
					onSubmit={draft.rememberSubmission}
				>
					<fieldset disabled={isPending} className="min-w-0 space-y-6">
						<input type="hidden" name="locale" value="en" />
						<DraftRecoveryFields draft={draft} />
						<Field
							labelProps={{ htmlFor: 'v2-title', children: i18n._('Title') }}
							inputProps={{
								id: 'v2-title',
								type: 'text',
								className: 'h-11',
								...draft.field('title'),
							}}
						/>
						<div className="space-y-3">
							<Label className="block" htmlFor="v2-content">
								{i18n._('Content')}
							</Label>
							<div className="rounded-lg border border-input bg-background shadow-sm">
								<MDXEditorComponent
									textareaId="v2-content"
									imageUploadHandler={handleImageUpload}
									videoUploadHandler={
										canUploadVideo ? handleVideoUpload : undefined
									}
									videoLanguage="en"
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
						<details className="rounded-lg border px-4">
							<summary className="cursor-pointer py-3 font-medium">
								{i18n._('Details and sharing')}
							</summary>
							<div className="space-y-5 pb-4 pt-1">
								<Field
									labelProps={{
										htmlFor: 'v2-description',
										children: i18n._('Description'),
									}}
									inputProps={{
										id: 'v2-description',
										...draft.field('description'),
										type: 'text',
									}}
								/>
								<Field
									labelProps={{
										htmlFor: 'v2-slug',
										children: i18n._('Slug (optional)'),
									}}
									inputProps={{
										id: 'v2-slug',
										type: 'text',
										...draft.field('slug'),
									}}
								/>
								<Field
									labelProps={{
										htmlFor: 'v2-preview-title',
										children: i18n._('Link preview title (optional)'),
									}}
									inputProps={{
										id: 'v2-preview-title',
										...draft.field('previewTitle'),
										type: 'text',
									}}
								/>
								<TextareaField
									labelProps={{
										htmlFor: 'v2-preview-description',
										children: i18n._('Link preview description (optional)'),
									}}
									textareaProps={{
										id: 'v2-preview-description',
										...draft.field('previewDescription'),
									}}
								/>
								<div className="space-y-2">
									<p className="text-sm font-medium">
										{i18n._('Preview image (optional)')}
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
												? i18n._('Selected image: {id}', {
														id: draft.values.previewImageId,
													})
												: i18n._('No preview image selected.')}
										</p>
									)}
									<ImagePicker
										onSelect={(image) => {
											setPreviewImage(image)
											draft.setField('previewImageId', image.id)
										}}
										triggerLabel={
											draft.values.previewImageId
												? i18n._('Change preview image')
												: i18n._('Choose preview image')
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
											{i18n._('Remove preview image')}
										</Button>
									) : null}
								</div>
							</div>
						</details>
						<Field
							labelProps={{
								htmlFor: 'v2-publish-at',
								children: i18n._('Schedule (optional)'),
							}}
							inputProps={{
								id: 'v2-publish-at',
								...draft.field('publishAt'),
								type: 'datetime-local',
								className: 'h-11 min-w-0',
							}}
						/>
						{actionData?.error ? (
							<p className="text-sm text-destructive">{actionData.error}</p>
						) : null}
						{actionData?.editUrl ? (
							<Button asChild variant="outline">
								<Link to={actionData.editUrl}>
									{i18n._('Open saved draft')}
								</Link>
							</Button>
						) : null}
						{draft.revision ? (
							<p className="text-sm text-muted-foreground" role="status">
								{i18n._('Unsaved changes')}
							</p>
						) : null}
						<div className="sticky bottom-0 z-10 -mx-6 flex flex-wrap gap-3 border-t bg-background/95 px-6 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur sm:static sm:m-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
							<StatusButton
								name="intent"
								value="save-draft"
								type="submit"
								className="h-11"
								status={isPending ? 'pending' : 'idle'}
								disabled={isPending || draft.isMediaUploading}
							>
								{i18n._('Save draft')}
							</StatusButton>
							<Button
								name="intent"
								value="publish"
								type="submit"
								className="h-11"
								disabled={isPending || draft.isMediaUploading}
							>
								{i18n._('Publish now')}
							</Button>
							<Button
								name="intent"
								value="schedule"
								type="submit"
								className="h-11"
								disabled={isPending || draft.isMediaUploading}
							>
								{i18n._('Schedule after saving')}
							</Button>
						</div>
					</fieldset>
				</Form>
			</div>
		</div>
	)
}

function LegacyNewPost({
	images,
	canUploadVideo,
}: Extract<Awaited<ReturnType<typeof loader>>, { publicationMode: false }>) {
	const actionData = useActionData<typeof action>()
	const navigation = useNavigation()
	const isPending = navigation.state === 'submitting'
	const handleImageUpload = useFileUploader({
		path: '/admin/fragments/images/create',
	})
	const handleVideoUpload = useFileUploader({
		path: '/admin/fragments/videos/create',
		mediaType: 'video',
	})
	const [isMediaUploading, setIsMediaUploading] = useState(false)

	const [form, fields] = useForm({
		id: 'new-post-form',
		constraint: getZodConstraint(PostSchema),
		lastResult:
			actionData && 'result' in actionData ? actionData.result : undefined,
		onValidate({ formData }) {
			return parseWithZod(formData, {
				schema: PostSchema,
				error: postFormError,
			})
		},
		shouldRevalidate: 'onBlur',
	})

	const [content, setContent] = useState('')
	const contentRef = useRef<HTMLTextAreaElement>(null)

	// Sync MDEditor value with the hidden textarea
	useEffect(() => {
		if (contentRef.current) {
			contentRef.current.value = content
		}
	}, [content])

	return (
		<div className="min-h-screen bg-background">
			<div className="container mx-auto max-w-4xl space-y-8 p-6">
				<div className="space-y-2">
					<h1 className="text-3xl font-bold">{i18n._('New Post')}</h1>
					<p className="text-muted-foreground">
						{i18n._('Create a new blog post or fragment')}
					</p>
				</div>

				<Form method="post" {...getFormProps(form)} className="space-y-8">
					<Field
						labelProps={{
							htmlFor: fields.title.id,
							children: i18n._('Title'),
						}}
						inputProps={{
							...getInputProps(fields.title, { type: 'text' }),
						}}
						errors={fields.title.errors}
					/>
					<Field
						labelProps={{
							htmlFor: fields.description.id,
							children: i18n._('Description'),
						}}
						inputProps={{
							...getInputProps(fields.description, { type: 'text' }),
						}}
						errors={fields.description.errors}
					/>
					<Field
						labelProps={{
							htmlFor: fields.previewTitle.id,
							children: i18n._('Link preview title (optional)'),
						}}
						inputProps={{
							...getInputProps(fields.previewTitle, { type: 'text' }),
						}}
						errors={fields.previewTitle.errors}
					/>
					<TextareaField
						labelProps={{
							htmlFor: fields.previewDescription.id,
							children: i18n._('Link preview description (optional)'),
						}}
						textareaProps={getTextareaProps(fields.previewDescription)}
						errors={fields.previewDescription.errors}
					/>
					<div>
						<Field
							labelProps={{
								htmlFor: fields.previewImageId.id,
								children: i18n._('Link preview image ID (optional)'),
							}}
							inputProps={{
								...getInputProps(fields.previewImageId, { type: 'text' }),
								list: 'preview-image-options',
							}}
							errors={fields.previewImageId.errors}
						/>
						<datalist id="preview-image-options">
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
							children: i18n._(
								'Slug (optional - defaults to kebab-cased title)',
							),
						}}
						inputProps={{
							...getInputProps(fields.slug, { type: 'text' }),
						}}
						errors={fields.slug.errors}
					/>
					<Field
						labelProps={{
							htmlFor: fields.publishAt.id,
							children: i18n._('Publish date (leave blank to save as a draft)'),
						}}
						inputProps={{
							...getInputProps(fields.publishAt, { type: 'datetime-local' }),
						}}
						errors={fields.publishAt.errors}
					/>

					<div className="space-y-3">
						<label className="block text-sm font-medium">
							{i18n._('Content')}
						</label>
						<div className="rounded-lg border border-input bg-background shadow-sm">
							<MDXEditorComponent
								imageUploadHandler={handleImageUpload}
								videoUploadHandler={
									canUploadVideo ? handleVideoUpload : undefined
								}
								videoLanguage="en"
								onUploadingChange={setIsMediaUploading}
								markdown={content}
								onChange={setContent}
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

					<StatusButton
						type="submit"
						status={isPending ? 'pending' : (form.status ?? 'idle')}
						disabled={isPending || isMediaUploading}
						className="min-h-11 flex-1"
					>
						{i18n._('Create Post')}
					</StatusButton>
				</Form>
			</div>
		</div>
	)
}
