import { useEffect, useRef, useState } from 'react'
import WheelPoemTextInput from '#app/digital-poetics/TextInput.tsx'
import WheelEditor from '#app/digital-poetics/WheelEditor.tsx'
import { getUiFormatLocale, i18n } from '#app/i18n/index.ts'
import { saveSession } from './save-session.ts'

const SESSION_STORAGE_KEY = 'wheel-poem-sessions'
const PENDING_SESSION_STORAGE_KEY = 'wheel-poem-pending-session-id'
const MAX_SAVED_SESSIONS = 8
// The library distributes text using a radius of 300 before an SVG exists.
// Persist that input, since resizing the display must not rearrange the words.
const DISTRIBUTION_RADIUS = 300

interface StoredSession {
	id: string
	text: string
	rotations: number[]
	wheelSize: number
	updatedAt: string
}

function hashText(text: string) {
	let hash = 0
	for (let index = 0; index < text.length; index++) {
		hash = (hash << 5) - hash + text.charCodeAt(index)
		hash |= 0
	}
	return `${Math.abs(hash).toString(36)}-${text.length.toString(36)}`
}

function truncateSessionText(text: string, maxLength = 28) {
	const normalized = text.trim().replace(/\s+/g, ' ')
	if (!normalized) return i18n._('(empty)')
	return normalized.length > maxLength
		? `${normalized.slice(0, maxLength - 1)}…`
		: normalized
}

function formatSessionTimestamp(timestamp: string) {
	try {
		return new Intl.DateTimeFormat(getUiFormatLocale(), {
			dateStyle: 'medium',
			timeStyle: 'short',
		}).format(new Date(timestamp))
	} catch (error) {
		console.error('Failed to format wheel session timestamp', error)
		return timestamp
	}
}

function normalizeRotations(rotations: unknown): number[] {
	if (!Array.isArray(rotations)) return Array(10).fill(0)
	const normalized = rotations
		.slice(0, 10)
		.map((value) => (Number.isFinite(value as number) ? Number(value) : 0))
	while (normalized.length < 10) normalized.push(0)
	return normalized.map((value) => ((value % 360) + 360) % 360)
}

function coerceSession(entry: unknown): StoredSession | null {
	if (!entry || typeof entry !== 'object') return null
	const candidate = entry as Partial<StoredSession> & { rotations?: unknown }
	if (
		typeof candidate.id !== 'string' ||
		typeof candidate.text !== 'string' ||
		typeof candidate.updatedAt !== 'string'
	) {
		return null
	}

	return {
		id: candidate.id,
		text: candidate.text,
		rotations: normalizeRotations(candidate.rotations),
		wheelSize:
			typeof candidate.wheelSize === 'number' &&
			Number.isFinite(candidate.wheelSize) &&
			candidate.wheelSize > 0
				? candidate.wheelSize
				: DISTRIBUTION_RADIUS,
		updatedAt: candidate.updatedAt,
	}
}

type SavedSessionsListProps = {
	sessions: StoredSession[]
	onResume: (session: StoredSession) => void
}

function SavedSessionsList({ sessions, onResume }: SavedSessionsListProps) {
	if (sessions.length === 0) {
		return null
	}

	// TODO: why do we need to use custom `rounded` here? Why isn't `rounded-xl` enough? Effing Tailwind 🙄
	return (
		<aside className="flex h-max flex-col gap-3 rounded-[.5rem] border border-border bg-card/50 p-4 shadow-sm">
			<h2 className="text-base font-semibold text-foreground">
				{i18n._('Continue where you left off?')}
			</h2>
			<div className="flex flex-col gap-2">
				{sessions.slice(0, 5).map((session) => (
					<button
						key={session.id}
						type="button"
						onClick={() => onResume(session)}
						className="group w-full rounded-xl border border-border/70 bg-background px-4 py-3 text-left transition hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
					>
						<span className="block text-sm font-medium text-foreground group-hover:text-foreground">
							{truncateSessionText(session.text)}
						</span>
						<span className="block text-xs text-muted-foreground">
							{formatSessionTimestamp(session.updatedAt)}
						</span>
					</button>
				))}
			</div>
		</aside>
	)
}

export default function WheelApp() {
	const [savedSessions, setSavedSessions] = useState<StoredSession[]>([])
	const [activeId, setActiveId] = useState<string | null>(null)
	const lastEdit = useRef(0)
	const active = savedSessions.find((session) => session.id === activeId)

	useEffect(() => {
		try {
			const raw = localStorage.getItem(SESSION_STORAGE_KEY)
			if (!raw) return
			const parsed: unknown = JSON.parse(raw)
			if (!Array.isArray(parsed)) return
			const sessions = parsed
				.map(coerceSession)
				.filter((session): session is StoredSession => session !== null)
				.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
				.slice(0, MAX_SAVED_SESSIONS)
			setSavedSessions(sessions)
			const pending = localStorage.getItem(PENDING_SESSION_STORAGE_KEY)
			if (pending) {
				localStorage.removeItem(PENDING_SESSION_STORAGE_KEY)
				const draft =
					document.querySelector<HTMLTextAreaElement>('#text-input')?.value
				if (!draft && sessions.some((s) => s.id === pending))
					setActiveId(pending)
			}
		} catch (error) {
			console.error('Unable to load saved wheel poem sessions', error)
		}
	}, [])

	function save(session: Omit<StoredSession, 'updatedAt'>) {
		// Consecutive turns can share a timestamp on low-precision clocks.
		lastEdit.current = Math.max(Date.now(), lastEdit.current + 1)
		const updated = {
			...session,
			updatedAt: new Date(lastEdit.current).toISOString(),
		}
		const next = [
			updated,
			...savedSessions.filter((s) => s.id !== updated.id),
		].slice(0, MAX_SAVED_SESSIONS)
		setSavedSessions(next)
		setActiveId(updated.id)
		try {
			localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next))
		} catch (error) {
			console.error('Unable to save wheel poem locally', error)
		}
		void saveSession(
			'wheel-poem',
			new URLSearchParams({
				...updated,
				rotations: JSON.stringify(updated.rotations),
				wheelSize: String(updated.wheelSize),
			}),
		)
	}

	return (
		<div className="container">
			{active ? (
				<WheelEditor
					text={active.text}
					wheelSize={active.wheelSize}
					rotations={active.rotations}
					onRotate={(rotations) => save({ ...active, rotations })}
					onNewText={() => setActiveId(null)}
				/>
			) : (
				<div
					className={`w-full lg:grid-rows-[auto,auto] ${savedSessions.length ? 'grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]' : ''}`}
				>
					<h1 className="text-2xl font-semibold tracking-tight text-foreground lg:col-span-2">
						{i18n._('Wheel Poem')}
					</h1>
					<WheelPoemTextInput
						onSubmit={(text) =>
							save({
								id: hashText(text),
								text,
								rotations: Array(10).fill(0),
								wheelSize: DISTRIBUTION_RADIUS,
							})
						}
						className="w-full"
					/>
					<div className="lg:pt-7">
						<SavedSessionsList
							sessions={savedSessions}
							onResume={(session) => setActiveId(session.id)}
						/>
					</div>
				</div>
			)}
		</div>
	)
}
