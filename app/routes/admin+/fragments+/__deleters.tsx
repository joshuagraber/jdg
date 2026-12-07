import React, { useState } from 'react'
import { useFetcher } from 'react-router'
import { toast } from 'sonner'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { StatusButton } from '#app/components/ui/status-button.tsx'
import { i18n } from '#app/i18n/index.ts'
import { type action as deletePostAction } from '#app/routes/admin+/fragments+/delete.tsx'
import { type action as deletePostImageAction } from '#app/routes/admin+/fragments+/images.delete.tsx'

export function DeletePost({
	postId,
	publicationMode,
}: {
	postId: string
	publicationMode: boolean
}) {
	const [showConfirmation, setShowConfirmation] = useState(false)
	const deleteFetcher = useFetcher<typeof deletePostAction>()

	React.useEffect(() => {
		if (deleteFetcher.data) {
			toast.success(
				publicationMode
					? i18n._('Post "{title}" archived.', {
							title: deleteFetcher.data.title,
						})
					: i18n._('Post "{title}" deleted.', {
							title: deleteFetcher.data.title,
						}),
			)
		}
	}, [deleteFetcher, publicationMode])

	return (
		<deleteFetcher.Form method="POST" action="/admin/fragments/delete">
			{!showConfirmation && (
				<Button
					onClick={() => setShowConfirmation(true)}
					variant="destructive"
					type="button"
				>
					<Icon name="trash" />{' '}
					{publicationMode ? i18n._('Archive post') : i18n._('Delete post')}
				</Button>
			)}
			{showConfirmation && (
				<div className="flex flex-col items-end">
					<p className="text-sm">
						{publicationMode
							? i18n._(
									'This removes the post from the site and cancels scheduled publications. Its drafts and history are kept.',
								)
							: i18n._('This permanently deletes the post.')}
					</p>
					<div className="flex gap-2">
						<StatusButton
							variant="destructive"
							type="submit"
							name="postId"
							value={postId}
							status={deleteFetcher.state === 'submitting' ? 'pending' : 'idle'}
						>
							<Icon name="trash" />
							{publicationMode ? i18n._('Archive post') : i18n._('Delete post')}
						</StatusButton>
						<Button
							variant="default"
							type="button"
							onClick={() => setShowConfirmation(false)}
						>
							{i18n._('Cancel')}
						</Button>
					</div>
				</div>
			)}
		</deleteFetcher.Form>
	)
}

export function DeleteImage({ imageId }: { imageId: string }) {
	const [showConfirmation, setShowConfirmation] = useState(false)
	const deleteFetcher = useFetcher<typeof deletePostImageAction>()

	React.useEffect(() => {
		if (deleteFetcher.data) {
			toast.success(i18n._('Image hidden from the media library.'))
		}
	}, [deleteFetcher])

	return (
		<deleteFetcher.Form method="POST" action="/admin/fragments/images/delete">
			{!showConfirmation && (
				<Button
					onClick={() => setShowConfirmation(true)}
					variant="destructive"
					type="button"
					className="w-full"
				>
					<Icon name="trash" />
					{i18n._('Hide from library')}
				</Button>
			)}
			{showConfirmation && (
				<div className="flex flex-wrap items-center gap-4 [&>button]:flex-1">
					<p className="basis-full text-sm text-muted-foreground">
						{i18n._(
							'Existing publications keep this asset. Replace it before publishing a new revision that uses it.',
						)}
					</p>
					<StatusButton
						type="submit"
						size="icon"
						variant="destructive"
						name="imageId"
						value={imageId}
						status={deleteFetcher.state !== 'idle' ? 'pending' : 'idle'}
					>
						<Icon name="trash" /> {i18n._('Confirm')}
					</StatusButton>
					<Button
						variant="default"
						type="button"
						onClick={() => setShowConfirmation(false)}
					>
						{i18n._('No, cancel')}
					</Button>
				</div>
			)}
		</deleteFetcher.Form>
	)
}

export function DeleteVideo({ id }: { id: string }) {
	const fetcher = useFetcher()
	const [showConfirmation, setShowConfirmation] = useState(false)

	return (
		<fetcher.Form action="/admin/fragments/videos/delete" method="POST">
			{!showConfirmation && (
				<Button
					onClick={() => setShowConfirmation(true)}
					variant="destructive"
					type="button"
					className="w-full"
				>
					<Icon name="trash" /> {i18n._('Hide from library')}
				</Button>
			)}
			{showConfirmation && (
				<div className="flex flex-wrap items-center gap-4 [&>button]:flex-1">
					<p className="basis-full text-sm text-muted-foreground">
						{i18n._(
							'Existing publications keep this asset. Replace it before publishing a new revision that uses it.',
						)}
					</p>
					<StatusButton
						variant="destructive"
						type="submit"
						name="id"
						value={id}
						status={fetcher.state === 'submitting' ? 'pending' : 'idle'}
					>
						<Icon name="trash" />
						{i18n._('Confirm')}
					</StatusButton>
					<Button
						variant="default"
						type="button"
						onClick={() => setShowConfirmation(false)}
					>
						{i18n._('No, cancel')}
					</Button>
				</div>
			)}
		</fetcher.Form>
	)
}
