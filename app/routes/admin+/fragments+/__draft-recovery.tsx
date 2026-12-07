import {
	type ChangeEvent,
	type FormEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from 'react'
import { useBeforeUnload, useBlocker } from 'react-router'
import { type PendingVideo } from '#app/components/mdx/editor'
import { Button } from '#app/components/ui/button'
import { getUiFormatLocale, i18n } from '#app/i18n/index.ts'

const fields = [
	'title',
	'slug',
	'content',
	'description',
	'previewTitle',
	'previewDescription',
	'previewImageId',
	'publishAt',
] as const

type DraftField = (typeof fields)[number]
type DraftValues = Record<DraftField, string>

type Draft = {
	values: DraftValues
	pendingVideo?: PendingVideo
	version: number
	revision: string
	creationKey?: string
	updatedAt?: number
}

const draftStoragePrefix = 'fragment-draft:'
const logoutMarker = 'fragment-draft-logout'

export function draftRecoveryKey(
	userId: string,
	postId?: string,
	locale?: string,
) {
	return `${draftStoragePrefix}${JSON.stringify([userId, postId, locale])}`
}

function recoveryRecordKey(scope: string, draft: Draft) {
	// Each revision has its own key so another tab or save response cannot erase newer work.
	const id = draft.revision || draft.creationKey
	return id ? `${scope}:${id}` : ''
}

function parseDraft(raw: string | null): Draft | null {
	try {
		const draft = JSON.parse(raw ?? 'null') as Partial<Draft> | null
		if (
			draft &&
			Number.isSafeInteger(draft.version) &&
			typeof draft.revision === 'string' &&
			(draft.creationKey === undefined ||
				typeof draft.creationKey === 'string') &&
			(draft.updatedAt === undefined || Number.isFinite(draft.updatedAt)) &&
			fields.every((field) => typeof draft.values?.[field] === 'string')
		) {
			const { pendingVideo, ...record } = draft as Draft
			return {
				...record,
				pendingVideo: parsePendingVideo(
					pendingVideo,
					record.values.content.length,
				),
			}
		}
	} catch {
		// An invalid record cannot be recovered.
	}
	return null
}

function parsePendingVideo(
	value: PendingVideo | undefined,
	contentLength: number,
) {
	if (!value || typeof value !== 'object') return undefined
	const {
		range,
		source,
		title,
		description,
		transcript,
		captionFileName,
		captionLanguage,
		transcriptFromCaptions,
	} = value
	if (
		!range ||
		!Number.isSafeInteger(range.start) ||
		!Number.isSafeInteger(range.end) ||
		range.start < 0 ||
		range.start > range.end ||
		range.end > contentLength ||
		typeof title !== 'string' ||
		typeof description !== 'string' ||
		typeof transcript !== 'string' ||
		(captionFileName !== undefined && typeof captionFileName !== 'string') ||
		(captionLanguage !== undefined && typeof captionLanguage !== 'string') ||
		(transcriptFromCaptions !== undefined &&
			typeof transcriptFromCaptions !== 'boolean')
	)
		return undefined

	if (source === null) return { ...value, captionFileName: undefined }
	if (!source || typeof source !== 'object') return undefined
	if ('fileName' in source && typeof source.fileName === 'string') return value
	if (
		'url' in source &&
		typeof source.url === 'string' &&
		/^\/resources\/post-videos\/[a-z0-9_-]+$/i.test(source.url) &&
		typeof source.label === 'string'
	) {
		const { captions } = source
		return {
			...value,
			captionFileName: undefined,
			source: {
				url: source.url,
				label: source.label,
				captions:
					captions &&
					typeof captions.url === 'string' &&
					/^\/resources\/post-video-captions\/[a-z0-9_-]+$/i.test(
						captions.url,
					) &&
					typeof captions.language === 'string'
						? { url: captions.url, language: captions.language }
						: undefined,
			},
		}
	}
	return undefined
}

function draftKeys(storage: Storage, prefix: string) {
	const keys: string[] = []
	for (let index = 0; index < storage.length; index++) {
		const key = storage.key(index)
		if (key?.startsWith(prefix)) keys.push(key)
	}
	return keys
}

function readDrafts(scope: string) {
	try {
		return draftKeys(localStorage, `${scope}:`)
			.flatMap((key) => {
				const draft = parseDraft(localStorage.getItem(key))
				return draft && recoveryRecordKey(scope, draft) === key
					? [{ key, draft }]
					: []
			})
			.sort((a, b) => (b.draft.updatedAt ?? 0) - (a.draft.updatedAt ?? 0))
	} catch {
		return []
	}
}

function readLogoutMarker() {
	try {
		return localStorage.getItem(logoutMarker)
	} catch {
		return undefined
	}
}

function persistDraft(
	scope: string,
	draft: Draft,
	logoutGeneration: string | null | undefined,
	previous?: Draft,
) {
	const key = recoveryRecordKey(scope, draft)
	if (!key) return true
	try {
		if (logoutGeneration !== localStorage.getItem(logoutMarker)) return false
		localStorage.setItem(key, JSON.stringify(draft))
		// A logout in another tab may have raced the write.
		if (logoutGeneration !== localStorage.getItem(logoutMarker)) {
			localStorage.removeItem(key)
			return false
		}
		const previousKey = previous && recoveryRecordKey(scope, previous)
		if (previousKey && previousKey !== key) localStorage.removeItem(previousKey)
		return true
	} catch {
		return false
	}
}

export function clearSubmittedDraft(form: FormData) {
	const key = form.get('_draftKey')
	if (typeof key !== 'string' || !key.startsWith(draftStoragePrefix)) return
	try {
		const draft = parseDraft(localStorage.getItem(key))
		if (draft && (draft.creationKey ?? null) === form.get('_creationKey')) {
			localStorage.removeItem(key)
		}
	} catch {
		// The server save still succeeded when storage is unavailable.
	}
}

export function clearFragmentDrafts() {
	const generation = crypto.randomUUID()
	try {
		localStorage.setItem(logoutMarker, generation)
	} catch {
		// Clearing the copies can make space for the marker below.
	}
	try {
		for (const key of draftKeys(localStorage, draftStoragePrefix)) {
			localStorage.removeItem(key)
		}
		localStorage.setItem(logoutMarker, generation)
	} catch {
		// Browsers may disable storage.
	}
	try {
		for (const key of draftKeys(sessionStorage, draftStoragePrefix)) {
			sessionStorage.removeItem(key)
		}
	} catch {
		// Session storage may also be unavailable.
	}
	window.dispatchEvent(new Event(logoutMarker))
}

export function useDraftRecovery(
	scope: string,
	defaultValues: DraftValues,
	serverVersion = 0,
	isMediaUploading = false,
	creationKey?: string,
) {
	const [draft, setDraft] = useState<Draft>(() => ({
		values: defaultValues,
		version: serverVersion,
		revision: '',
		creationKey,
	}))
	const current = useRef(draft)
	const latestDefaults = useRef(draft)
	latestDefaults.current = {
		values: defaultValues,
		version: serverVersion,
		revision: '',
		creationKey,
	}
	const generation = useRef<string | null | undefined>(undefined)
	const submitted = useRef<Draft>()
	const persisted = useRef<Draft>()
	const signedOut = useRef(false)
	const [loggedOut, setLoggedOut] = useState(false)
	const [recovered, setRecovered] = useState(false)
	const [storageFailed, setStorageFailed] = useState(false)
	const [copies, setCopies] = useState<ReturnType<typeof readDrafts>>([])
	const mediaInProgress = isMediaUploading || Boolean(draft.pendingVideo)

	useEffect(() => {
		generation.current = readLogoutMarker()

		// Older builds stored one recovery copy in the current tab.
		try {
			const legacy = parseDraft(sessionStorage.getItem(scope))
			if (
				generation.current === null &&
				legacy &&
				(legacy.revision || legacy.creationKey)
			) {
				if (!persistDraft(scope, legacy, generation.current)) {
					current.current = legacy
					setDraft(legacy)
					setRecovered(true)
					setStorageFailed(true)
				} else {
					sessionStorage.removeItem(scope)
				}
			}
		} catch {
			// Older recovery storage is optional.
		}

		const available = readDrafts(scope)
		setCopies(available)
		if (available[0] && !current.current.revision) {
			current.current = available[0].draft
			persisted.current = available[0].draft
			setDraft(available[0].draft)
			setRecovered(true)
		}

		function onLogout() {
			signedOut.current = true
			try {
				sessionStorage.removeItem(scope)
			} catch {
				// The previous editor will still be locked.
			}
			current.current = latestDefaults.current
			persisted.current = undefined
			setDraft(latestDefaults.current)
			setCopies([])
			setLoggedOut(true)
			setRecovered(false)
			setStorageFailed(false)
		}

		function onStorage(event: StorageEvent) {
			if (
				(event.key === logoutMarker || event.key === null) &&
				generation.current !== readLogoutMarker()
			) {
				onLogout()
			} else if (
				!signedOut.current &&
				(event.key?.startsWith(`${scope}:`) || event.key === null)
			) {
				setCopies(readDrafts(scope))
			}
		}

		window.addEventListener('storage', onStorage)
		window.addEventListener(logoutMarker, onLogout)
		return () => {
			window.removeEventListener('storage', onStorage)
			window.removeEventListener(logoutMarker, onLogout)
		}
	}, [scope])

	useEffect(() => {
		const previous = current.current
		if (
			signedOut.current ||
			mediaInProgress ||
			previous.revision ||
			previous.version >= serverVersion
		)
			return
		current.current = latestDefaults.current
		setDraft(latestDefaults.current)
	}, [mediaInProgress, serverVersion])

	const updateDraft = useCallback(
		(next: Draft) => {
			current.current = next
			setDraft(next)
			const previous = persisted.current
			const stored = persistDraft(scope, next, generation.current, previous)
			setStorageFailed(!stored)
			if (stored) {
				persisted.current = next
				if (previous) {
					const previousKey = recoveryRecordKey(scope, previous)
					setCopies((copies) =>
						copies.filter((copy) => copy.key !== previousKey),
					)
				}
			}
		},
		[scope],
	)

	function setField(field: DraftField, value: string) {
		const previous = current.current
		if (signedOut.current || previous.values[field] === value) return
		updateDraft({
			...previous,
			values: { ...previous.values, [field]: value },
			revision: crypto.randomUUID(),
			updatedAt: Date.now(),
		})
	}

	function setPendingVideo(video: PendingVideo | null) {
		const previous = current.current
		if (signedOut.current) return
		updateDraft({
			...previous,
			pendingVideo: video ?? undefined,
			revision: crypto.randomUUID(),
			updatedAt: Date.now(),
		})
	}

	function insertPendingVideo(content: string) {
		const previous = current.current
		if (signedOut.current) return
		updateDraft({
			...previous,
			values: { ...previous.values, content },
			pendingVideo: undefined,
			revision: crypto.randomUUID(),
			updatedAt: Date.now(),
		})
	}

	const acceptVersion = useCallback(
		(version: number, submittedRevision: string, saved: boolean) => {
			const previous = current.current
			if (
				signedOut.current ||
				submitted.current?.revision !== submittedRevision ||
				version <= previous.version
			)
				return
			submitted.current = undefined
			if (saved && previous.revision === submittedRevision) {
				const next = { ...previous, version, revision: '' }
				current.current = next
				persisted.current = undefined
				setDraft(next)
				setRecovered(false)
				setStorageFailed(false)
				setCopies(readDrafts(scope))
				return
			}
			updateDraft({
				...previous,
				version,
				revision: previous.revision ? crypto.randomUUID() : '',
				updatedAt: Date.now(),
			})
		},
		[scope, updateDraft],
	)

	function discard() {
		try {
			const key = recoveryRecordKey(scope, persisted.current ?? current.current)
			if (key) localStorage.removeItem(key)
			sessionStorage.removeItem(scope)
		} catch {
			setStorageFailed(true)
			return
		}
		const next = {
			...latestDefaults.current,
			creationKey: creationKey ? crypto.randomUUID() : undefined,
		}
		current.current = next
		persisted.current = undefined
		setDraft(next)
		setRecovered(false)
		setStorageFailed(false)
		setCopies(readDrafts(scope))
	}

	const blocker = useBlocker(
		({ currentLocation, nextLocation }) =>
			!signedOut.current &&
			(Boolean(current.current.revision) || mediaInProgress) &&
			(currentLocation.pathname !== nextLocation.pathname ||
				currentLocation.search !== nextLocation.search),
	)
	useEffect(() => {
		if (blocker.state !== 'blocked') return
		if (
			window.confirm(
				blocker.location.pathname === '/logout'
					? i18n._(
							'Sign out? This removes draft recovery copies in this browser.',
						)
					: isMediaUploading
						? i18n._(
								'Leave this editor? The media upload is still in progress.',
							)
						: storageFailed
							? i18n._('Leave this editor? Your unsaved changes may be lost.')
							: i18n._(
									'Leave this editor? You can recover your unsaved changes in this browser.',
								),
			)
		) {
			blocker.proceed()
		} else {
			blocker.reset()
		}
	}, [blocker, isMediaUploading, storageFailed])
	useBeforeUnload((event) => {
		if (signedOut.current || (!current.current.revision && !mediaInProgress))
			return
		event.preventDefault()
		event.returnValue = ''
	})

	const key = recoveryRecordKey(scope, draft)
	return {
		key: persisted.current ? recoveryRecordKey(scope, persisted.current) : key,
		creationKey: draft.creationKey,
		revision: draft.revision,
		values: draft.values,
		version: draft.version,
		recovered,
		stale: Boolean(draft.revision) && draft.version < serverVersion,
		storageFailed,
		loggedOut,
		isMediaUploading: mediaInProgress,
		pendingVideo: draft.pendingVideo ?? null,
		setPendingVideo,
		insertPendingVideo,
		otherCopies: copies.filter((copy) => copy.key !== key),
		setField,
		acceptVersion,
		discard,
		restoreCopy(key: string) {
			const available = readDrafts(scope)
			const copy = available.find((record) => record.key === key)
			if (!copy || signedOut.current) return
			current.current = copy.draft
			persisted.current = copy.draft
			setDraft(copy.draft)
			setCopies(available)
			setRecovered(true)
			setStorageFailed(false)
		},
		rememberSubmission(event?: FormEvent<HTMLFormElement>) {
			if (signedOut.current || mediaInProgress) {
				event?.preventDefault()
				return
			}
			submitted.current = current.current
			if (creationKey && !current.current.revision) {
				const stored = persistDraft(scope, current.current, generation.current)
				if (stored) persisted.current = current.current
				setStorageFailed(!stored)
			}
		},
		field(name: DraftField) {
			return {
				name,
				value: draft.values[name],
				onChange: (
					event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
				) => setField(name, event.currentTarget.value),
			}
		},
	}
}

export function DraftRecoverySignedOut() {
	return (
		<div className="container mx-auto max-w-4xl space-y-4 p-6">
			<p role="status">
				{i18n._(
					'You signed out in this browser. Reload the page to sign in and edit.',
				)}
			</p>
			<Button type="button" onClick={() => window.location.reload()}>
				{i18n._('Reload page')}
			</Button>
		</div>
	)
}

export function DraftRecoveryFields({
	draft,
}: {
	draft: ReturnType<typeof useDraftRecovery>
}) {
	return (
		<>
			<input type="hidden" name="_draftKey" value={draft.key} />
			<input type="hidden" name="_draftRevision" value={draft.revision} />
			{draft.creationKey ? (
				<input type="hidden" name="_creationKey" value={draft.creationKey} />
			) : null}
			{draft.recovered || draft.stale || draft.storageFailed ? (
				<div role="status" className="space-y-2 rounded-md border p-4 text-sm">
					{draft.stale ? (
						<p>
							{i18n._(
								'A newer version was saved. Copy any edits you want to keep before loading the saved version.',
							)}
						</p>
					) : draft.recovered ? (
						<p>{i18n._('Recovered unsaved changes from this browser.')}</p>
					) : null}
					{draft.storageFailed ? (
						<p>
							{i18n._(
								'Your changes may be lost if you close or reload this page. Save your draft when you can.',
							)}
						</p>
					) : null}
					{draft.recovered || draft.stale ? (
						<Button
							type="button"
							variant="outline"
							disabled={draft.isMediaUploading}
							onClick={() => {
								if (
									window.confirm(
										i18n._('Discard the unsaved changes in this editor?'),
									)
								)
									draft.discard()
							}}
						>
							{draft.stale
								? i18n._('Load saved version')
								: i18n._('Discard recovered changes')}
						</Button>
					) : null}
				</div>
			) : null}
			{draft.otherCopies.length ? (
				<div className="space-y-2 rounded-md border p-4 text-sm">
					<p>{i18n._('Other unsaved copies in this browser')}</p>
					{draft.otherCopies.map(({ key, draft: copy }) => (
						<Button
							key={key}
							type="button"
							variant="outline"
							disabled={draft.isMediaUploading || draft.storageFailed}
							onClick={() => draft.restoreCopy(key)}
						>
							{copy.values.title.trim() || i18n._('Untitled copy')}
							{copy.updatedAt
								? ` · ${new Date(copy.updatedAt).toLocaleString(getUiFormatLocale())}`
								: null}
						</Button>
					))}
				</div>
			) : null}
		</>
	)
}
