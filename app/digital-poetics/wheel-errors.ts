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

// Only known, fixed paths can appear in diagnostics. Never include a post slug.
const pages = new Map([
	['/', 'Homepage'],
	['/writing', 'Writing'],
	['/editing', 'Editing'],
	['/software', 'Software'],
	['/contact', 'Contact'],
	['/experiments', 'Experiments'],
	['/experiments/wheel-poem', 'Wheel Poem'],
	['/experiments/mathews-algorithm', "Mathews' Algorithm"],
	['/fragments', 'Fragments'],
])
const path = isFragmentsPage(location.pathname)
	? '/fragments'
	: location.pathname.toLowerCase().replace(/\/+$/, '') || '/'
const documentPath = pages.has(path) ? path : undefined
const page = pages.get(path) ?? 'Public page'
const labels: Record<WheelErrorSource, string> = {
	save: page + ' save failed',
	hydrate: page + ' hydration failed',
	error: page + ' runtime error',
	unhandledrejection: page + ' unhandled rejection',
	module: page + ' editor module failed to load',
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

		// Rebuild only the source-map references for frames we kept. Raw
		// debug metadata can contain other URLs, including query strings.
		const images = event.debug_meta?.images?.flatMap((image) =>
			image.type === 'sourcemap' &&
			/^[0-9a-f-]{36}$/i.test(image.debug_id) &&
			safeFrames.some((frame) => frame.filename === image.code_file)
				? [
						{
							type: image.type,
							code_file: image.code_file,
							debug_id: image.debug_id,
						},
					]
				: [],
		)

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
			debug_meta: images?.length ? { images } : undefined,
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
