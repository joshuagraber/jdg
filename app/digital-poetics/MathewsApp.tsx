import {
	type MathewsSessionData,
	restoreSessionData,
} from '@joshuagraber/digital-poetics'
import { useCallback, useEffect, useRef, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'
import MathewsAlgorithmWorkbench from './MathewsAlgorithm.tsx'
import { saveSession } from './save-session.ts'

const SESSION_STORAGE_KEY = 'mathews-algorithm-session'
const SESSION_ID_STORAGE_KEY = 'mathews-algorithm-session-id'
const SAVE_DELAY_MS = 700

function resolveMathewsSession() {
	try {
		const raw = window.localStorage.getItem(SESSION_STORAGE_KEY)
		if (raw) {
			const stored = JSON.parse(raw) as MathewsSessionData & {
				updatedAt?: string
			}
			const timestamp = Date.parse(stored?.updatedAt ?? '')
			return {
				session: restoreSessionData(stored) ?? undefined,
				timestamp: Number.isNaN(timestamp) ? 0 : timestamp,
			}
		}
	} catch (error) {
		console.error('Unable to restore Mathews algorithm session', error)
	}
	return { session: undefined, timestamp: 0 }
}

function resolveMathewsSessionId() {
	try {
		const existing = window.localStorage.getItem(SESSION_ID_STORAGE_KEY)
		if (existing) return existing
		const next = uuidv4()
		window.localStorage.setItem(SESSION_ID_STORAGE_KEY, next)
		return next
	} catch (error) {
		console.error('Unable to resolve Mathews algorithm session id', error)
		return uuidv4()
	}
}

export default function MathewsApp() {
	const [{ session: initialSession, timestamp }] = useState(
		resolveMathewsSession,
	)
	const lastEditAt = useRef(timestamp)
	const sessionId = useRef<string>()
	const lastSession = useRef<string>()
	const pendingSave = useRef<{ payload: URLSearchParams; timer: number }>()

	const flushSave = useCallback(() => {
		const pending = pendingSave.current
		if (!pending) return
		pendingSave.current = undefined
		window.clearTimeout(pending.timer)
		void saveSession('mathews-algorithm', pending.payload)
	}, [])

	useEffect(() => {
		window.addEventListener('pagehide', flushSave)
		return () => {
			window.removeEventListener('pagehide', flushSave)
			flushSave()
		}
	}, [flushSave])

	const handleSessionChange = useCallback(
		(session: MathewsSessionData) => {
			const serializedSession = JSON.stringify(session)
			const previousSession = lastSession.current
			if (previousSession === serializedSession) return
			lastSession.current = serializedSession
			if (previousSession === undefined) return

			lastEditAt.current = Math.max(Date.now(), lastEditAt.current + 1)
			const updatedAt = new Date(lastEditAt.current).toISOString()
			try {
				window.localStorage.setItem(
					SESSION_STORAGE_KEY,
					JSON.stringify({ ...session, updatedAt }),
				)
			} catch (error) {
				console.error('Unable to save Mathews algorithm session', error)
			}

			sessionId.current ??= resolveMathewsSessionId()
			const payload = new URLSearchParams({
				id: sessionId.current,
				size: String(session.size),
				table: JSON.stringify(session.table),
				shiftPasses: String(session.shiftPasses ?? 1),
				updatedAt,
			})

			window.clearTimeout(pendingSave.current?.timer)
			pendingSave.current = {
				payload,
				timer: window.setTimeout(flushSave, SAVE_DELAY_MS),
			}
		},
		[flushSave],
	)

	return (
		<MathewsAlgorithmWorkbench
			initialSession={initialSession}
			initialSize={4}
			onSessionChange={handleSessionChange}
			className="w-full"
		/>
	)
}
