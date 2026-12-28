import { type reportWheelError } from './wheel-errors.ts'

export type WheelErrorSource =
	| 'save'
	| 'hydrate'
	| 'error'
	| 'unhandledrejection'
	| 'module'

declare global {
	interface Window {
		reportWheelError?: (reason: unknown, source: 'save' | 'hydrate') => void
	}
}

const errorsUrl = (document.currentScript as HTMLScriptElement | null)?.dataset
	.errors

if (window.ENV?.SENTRY_DSN && errorsUrl) {
	const moduleUrl = errorsUrl
	let client:
		| Promise<{ reportWheelError: typeof reportWheelError } | undefined>
		| undefined
	let reports = 0

	function report(reason: unknown, source: WheelErrorSource) {
		if (reports >= 10) return
		reports++
		// Keep a rejected download from triggering another download or a global rejection.
		client ??= import(moduleUrl).catch(() => undefined)
		void client
			.then((module) => module?.reportWheelError(reason, source))
			.catch(() => {})
	}

	window.reportWheelError = report
	window.addEventListener(
		'error',
		(event: Event) => {
			if (event instanceof ErrorEvent) {
				if (/^(?:chrome|moz|safari|safari-web)-extension:/.test(event.filename))
					return
				const error = event.error
				if (error instanceof Error) {
					report(error, 'error')
				} else {
					const fallback = new Error()
					fallback.stack = `Error\n    at ${event.filename}:${event.lineno}:${event.colno}`
					report(fallback, 'error')
				}
			} else if (
				event.target instanceof HTMLScriptElement &&
				event.target.type === 'module' &&
				event.target.src.startsWith(location.origin + '/assets/') &&
				/^\/assets\/wheel-island-[^/]+\.js$/.test(
					new URL(event.target.src).pathname,
				)
			) {
				const error = new Error()
				error.stack = `Error\n    at ${event.target.src}:0:0`
				report(error, 'module')
			}
		},
		true,
	)
	window.addEventListener('unhandledrejection', (event) => {
		report(event.reason, 'unhandledrejection')
	})
}
