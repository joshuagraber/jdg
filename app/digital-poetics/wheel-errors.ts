import { init, captureException } from '@sentry/browser'
import { type WheelErrorSource } from './wheel-monitor.ts'

function isFragmentsPage(pathname: string) {
	try {
		const segment = pathname.split('/', 2)[1] ?? ''
		return decodeURIComponent(segment).toLowerCase() === 'fragments'
	} catch {
		return false
	}
}

const documentPath = isFragmentsPage(location.pathname)
	? '/fragments'
	: [
			'/',
			'/contact',
			'/writing',
			'/experiments',
			'/experiments/wheel-poem',
		].find((path) => path === location.pathname)
const page =
	documentPath === '/'
		? 'Homepage'
		: documentPath === '/contact'
			? 'Contact'
			: documentPath === '/writing'
				? 'Writing'
				: documentPath === '/experiments'
					? 'Experiments'
					: documentPath === '/fragments'
						? 'Fragments'
						: 'Wheel Poem'
const labels: Record<WheelErrorSource, string> = {
	save: 'Wheel Poem save failed',
	hydrate: 'Wheel Poem hydration failed',
	error: page + ' runtime error',
	unhandledrejection: page + ' unhandled rejection',
	module: 'Wheel Poem editor module failed to load',
}

init({
	dsn: window.ENV.SENTRY_DSN,
	environment: window.ENV.MODE,
	release: window.ENV.RELEASE_VERSION || window.ENV.COMMIT_SHA || 'development',
	dist: window.ENV.COMMIT_SHA || undefined,
	defaultIntegrations: false,
	sendClientReports: false,
	sendDefaultPii: false,
	beforeSend(event) {
		const source = event.tags?.wheel_source as WheelErrorSource
		const exception = event.exception?.values?.[0]
		if (!Object.hasOwn(labels, source) || !exception) return null

		const frames = exception.stacktrace?.frames ?? []
		if (
			frames.some((frame) =>
				/^(?:chrome|moz|safari|safari-web)-extension:/.test(
					frame.filename ?? '',
				),
			)
		)
			return null

		const safeFrames = frames.flatMap((frame) => {
			if (!frame.filename) return []
			try {
				const url = new URL(frame.filename)
				if (url.origin !== location.origin) return []
				// Restrict diagnostics to the public document and its built scripts.
				const pathname =
					url.pathname === location.pathname
						? documentPath
						: /^\/assets\/[\w.-]+\.js$/.test(url.pathname)
							? url.pathname
							: undefined
				if (!pathname) return []
				return [
					{
						filename: url.origin + pathname,
						lineno: frame.lineno,
						colno: frame.colno,
						in_app: true,
					},
				]
			} catch {
				return []
			}
		})

		// Only allow the fixed diagnostic and sanitized frames into the outgoing event.
		return {
			type: event.type,
			event_id: event.event_id,
			timestamp: event.timestamp,
			platform: event.platform,
			level: 'error',
			release: event.release,
			dist: event.dist,
			environment: event.environment,
			tags: { wheel_source: source },
			exception: {
				values: [
					{
						type: 'Error',
						value: labels[source],
						stacktrace: safeFrames.length ? { frames: safeFrames } : undefined,
					},
				],
			},
		}
	},
})

export function reportWheelError(reason: unknown, source: WheelErrorSource) {
	const error = new Error(labels[source])
	error.stack = undefined
	// Copy only the stack onto the fixed diagnostic; beforeSend sanitizes the parsed frames.
	if (reason instanceof Error && typeof reason.stack === 'string')
		error.stack = reason.stack
	captureException(error, { tags: { wheel_source: source } })
}
