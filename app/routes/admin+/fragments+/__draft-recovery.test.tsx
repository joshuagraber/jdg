// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react'
import { useState } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, test, vi } from 'vitest'
import {
	clearFragmentDrafts,
	clearSubmittedDraft,
	draftRecoveryKey,
	DraftRecoveryFields,
	DraftRecoverySignedOut,
	useDraftRecovery,
} from './__draft-recovery'

const values = {
	title: 'Saved title',
	slug: 'saved-title',
	content: 'Saved content',
	description: '',
	previewTitle: '',
	previewDescription: '',
	previewImageId: '',
	publishAt: '',
}
const key = draftRecoveryKey('editor', 'post', 'en')

function Editor({
	version,
	creationKey,
	scope = key,
}: {
	version: number
	creationKey?: string
	scope?: string
}) {
	const draft = useDraftRecovery(scope, values, version, false, creationKey)
	if (draft.loggedOut) return <DraftRecoverySignedOut />
	return (
		<form
			aria-label="Draft"
			onSubmit={(event) => {
				event.preventDefault()
				draft.rememberSubmission()
			}}
		>
			<DraftRecoveryFields draft={draft} />
			<input aria-label="Title" {...draft.field('title')} />
			<input aria-label="Version" readOnly value={draft.version} />
			<button type="submit" disabled={draft.stale}>
				Save draft
			</button>
		</form>
	)
}

function openEditor(version: number, creationKey?: string, scope?: string) {
	return render(
		<RouterProvider
			router={createMemoryRouter([
				{
					path: '/',
					element: (
						<Editor version={version} creationKey={creationKey} scope={scope} />
					),
				},
			])}
		/>,
	)
}

function submittedDraft() {
	return new FormData(
		screen.getByRole<HTMLFormElement>('form', { name: 'Draft' }),
	)
}

afterEach(() => {
	cleanup()
	localStorage.clear()
	sessionStorage.clear()
	vi.restoreAllMocks()
})

test('recovers unsaved changes with their original version after closing the browser', () => {
	const first = openEditor(2)
	fireEvent.change(screen.getByLabelText('Title'), {
		target: { value: 'Unsaved title' },
	})
	const unload = new Event('beforeunload', { cancelable: true })
	window.dispatchEvent(unload)
	expect(unload.defaultPrevented).toBe(true)
	first.unmount()
	sessionStorage.clear()

	openEditor(3)
	expect(screen.getByLabelText('Title')).toHaveValue('Unsaved title')
	expect(screen.getByLabelText('Version')).toHaveValue('2')
	expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
	vi.spyOn(window, 'confirm').mockReturnValue(true)
	fireEvent.click(screen.getByRole('button', { name: 'Load saved version' }))
	expect(screen.getByLabelText('Title')).toHaveValue('Saved title')
	expect(screen.getByLabelText('Version')).toHaveValue('3')
	expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled()
	expect(localStorage.length).toBe(0)
})

test('clears only the submitted draft revision on confirmation', () => {
	openEditor(2)
	fireEvent.change(screen.getByLabelText('Title'), {
		target: { value: 'Submitted title' },
	})
	const firstSubmission = submittedDraft()
	fireEvent.change(screen.getByLabelText('Title'), {
		target: { value: 'Newer local title' },
	})
	clearSubmittedDraft(firstSubmission)
	expect(
		localStorage.getItem(String(submittedDraft().get('_draftKey'))),
	).toContain('Newer local title')

	clearSubmittedDraft(submittedDraft())
	expect(localStorage.length).toBe(0)
})

test('keeps the creation key after resuming an unconfirmed pristine submission', () => {
	const original = openEditor(0, 'original-key')
	fireEvent.submit(screen.getByRole('form', { name: 'Draft' }))
	original.unmount()
	sessionStorage.clear()
	openEditor(0, 'new-loader-key')
	fireEvent.change(screen.getByLabelText('Title'), {
		target: { value: 'More edits' },
	})
	expect(submittedDraft().get('_creationKey')).toBe('original-key')
})

test('an older creation response cannot clear a new pristine draft in the same tab', () => {
	const original = openEditor(0, 'original-key')
	fireEvent.submit(screen.getByRole('form', { name: 'Draft' }))
	const originalSubmission = submittedDraft()
	original.unmount()
	openEditor(0, 'new-key')
	vi.spyOn(window, 'confirm').mockReturnValue(true)
	fireEvent.click(
		screen.getByRole('button', { name: 'Discard recovered changes' }),
	)
	fireEvent.submit(screen.getByRole('form', { name: 'Draft' }))
	const newKey = submittedDraft().get('_creationKey')

	clearSubmittedDraft(originalSubmission)

	expect(newKey).not.toBe('original-key')
	expect(
		localStorage.getItem(String(submittedDraft().get('_draftKey'))),
	).toContain(newKey)
})

test('a refreshed loader never replaces the source of an in-progress media insertion', () => {
	function UploadingEditor() {
		const [version, setVersion] = useState(1)
		const [uploading, setUploading] = useState(true)
		const draft = useDraftRecovery(
			key,
			{
				...values,
				content: version === 1 ? 'Original body' : 'New server body',
			},
			version,
			uploading,
		)
		return (
			<>
				<label>
					Content
					<textarea readOnly value={draft.values.content} />
				</label>
				<label>
					Version
					<input readOnly value={draft.version} />
				</label>
				<button onClick={() => setVersion(2)}>Refresh loader</button>
				<button
					onClick={() => {
						draft.setField('content', `${draft.values.content} plus image`)
						setUploading(false)
					}}
				>
					Finish upload
				</button>
			</>
		)
	}
	render(
		<RouterProvider
			router={createMemoryRouter([{ path: '/', element: <UploadingEditor /> }])}
		/>,
	)
	fireEvent.click(screen.getByRole('button', { name: 'Refresh loader' }))
	expect(screen.getByLabelText('Content')).toHaveValue('Original body')
	fireEvent.click(screen.getByRole('button', { name: 'Finish upload' }))
	expect(screen.getByLabelText('Content')).toHaveValue(
		'Original body plus image',
	)
	expect(screen.getByLabelText('Version')).toHaveValue('1')
})

test('offers both copies when two open editors change the same saved draft', () => {
	const first = openEditor(2)
	const second = openEditor(2)
	fireEvent.change(within(first.container).getByLabelText('Title'), {
		target: { value: 'First editor title' },
	})
	const firstSubmission = new FormData(
		within(first.container).getByRole<HTMLFormElement>('form', {
			name: 'Draft',
		}),
	)
	fireEvent.change(within(second.container).getByLabelText('Title'), {
		target: { value: 'Second editor title' },
	})

	first.unmount()
	second.unmount()
	openEditor(2)
	const activeTitle = (screen.getByLabelText('Title') as HTMLInputElement).value
	const otherTitle =
		activeTitle === 'First editor title'
			? 'Second editor title'
			: 'First editor title'
	fireEvent.click(screen.getByRole('button', { name: new RegExp(otherTitle) }))
	expect(screen.getByLabelText('Title')).toHaveValue(otherTitle)

	clearSubmittedDraft(firstSubmission)
	expect(localStorage.length).toBe(1)
	expect(localStorage.getItem(localStorage.key(0)!)).toContain(
		'Second editor title',
	)
})

test('scopes recovery to the signed-in user, post, and locale', () => {
	const original = openEditor(2)
	fireEvent.change(screen.getByLabelText('Title'), {
		target: { value: 'Unfinished English title' },
	})
	original.unmount()
	for (const scope of [
		draftRecoveryKey('another-user', 'post', 'en'),
		draftRecoveryKey('editor', 'another-post', 'en'),
		draftRecoveryKey('editor', 'post', 'fr'),
	]) {
		const editor = openEditor(2, undefined, scope)
		expect(screen.getByLabelText('Title')).toHaveValue('Saved title')
		editor.unmount()
	}

	openEditor(2)
	expect(screen.getByLabelText('Title')).toHaveValue('Unfinished English title')
})

test('migrates a tab-scoped recovery copy from the previous editor', () => {
	sessionStorage.setItem(
		key,
		JSON.stringify({
			values: { ...values, title: 'Earlier title' },
			revision: 'old',
			version: 2,
		}),
	)
	const first = openEditor(2)
	expect(screen.getByLabelText('Title')).toHaveValue('Earlier title')
	expect(sessionStorage.getItem(key)).toBeNull()
	first.unmount()

	openEditor(2)
	expect(screen.getByLabelText('Title')).toHaveValue('Earlier title')
})

test('logout clears fragment drafts, preserves unrelated storage, and locks the open editor', () => {
	openEditor(2)
	fireEvent.change(screen.getByLabelText('Title'), {
		target: { value: 'Unsaved title' },
	})
	const recordKey = String(submittedDraft().get('_draftKey'))
	sessionStorage.setItem(draftRecoveryKey('editor'), 'draft')
	sessionStorage.setItem('unrelated', 'keep me')
	localStorage.setItem('other-local-key', 'keep me too')

	act(() => clearFragmentDrafts())

	expect(sessionStorage.length).toBe(1)
	expect(sessionStorage.getItem('unrelated')).toBe('keep me')
	expect(localStorage.getItem('other-local-key')).toBe('keep me too')
	expect(localStorage.getItem(recordKey)).toBeNull()
	expect(screen.queryByLabelText('Title')).not.toBeInTheDocument()
	expect(screen.getByRole('status')).toHaveTextContent('You signed out')
})

test('logout in another tab resets and locks a still-mounted editor', () => {
	openEditor(2)
	fireEvent.change(screen.getByLabelText('Title'), {
		target: { value: 'Unsaved title' },
	})
	const recordKey = String(submittedDraft().get('_draftKey'))
	localStorage.setItem('fragment-draft-logout', 'another-tab-signed-out')
	localStorage.removeItem(recordKey)
	act(() => {
		window.dispatchEvent(
			new StorageEvent('storage', {
				key: 'fragment-draft-logout',
				storageArea: localStorage,
			}),
		)
	})

	expect(screen.queryByLabelText('Title')).not.toBeInTheDocument()
	expect(screen.getByRole('button', { name: 'Reload page' })).toBeVisible()
	expect(localStorage.getItem(recordKey)).toBeNull()
})

test('leaves the previous recovery copy intact when a later write fails', () => {
	openEditor(2)
	fireEvent.change(screen.getByLabelText('Title'), {
		target: { value: 'Stored title' },
	})
	const recordKey = String(submittedDraft().get('_draftKey'))
	vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
		throw new DOMException('Storage quota exceeded', 'QuotaExceededError')
	})
	fireEvent.change(screen.getByLabelText('Title'), {
		target: { value: 'More recent title' },
	})
	expect(screen.getByLabelText('Title')).toHaveValue('More recent title')
	expect(screen.getByRole('status')).toHaveTextContent(
		'Your changes may be lost if you close or reload this page.',
	)
	expect(localStorage.getItem(recordKey)).toContain('Stored title')

	clearSubmittedDraft(submittedDraft())
	expect(localStorage.getItem(recordKey)).toBeNull()
})
