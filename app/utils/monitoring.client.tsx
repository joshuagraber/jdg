import {
	init as sentryInit,
	browserTracingIntegration,
	captureException,
	browserProfilingIntegration,
} from '@sentry/remix'
import { useEffect } from 'react'
import { useLocation, useMatches } from 'react-router'

export function init() {
	sentryInit({
		dsn: ENV.SENTRY_DSN,
		environment: ENV.MODE,
		release: ENV.RELEASE_VERSION || ENV.COMMIT_SHA || 'development',
		dist: ENV.COMMIT_SHA || undefined,
		beforeSend(event) {
			try {
				const maybeUrl = event.request?.url
				if (!maybeUrl) return event
				// Guard against invalid/relative URLs coming from extensions or SDK internals
				const url = new URL(maybeUrl)
				if (
					url.protocol === 'chrome-extension:' ||
					url.protocol === 'moz-extension:'
				) {
					// This error is from a browser extension, ignore it
					return null
				}
				return event
			} catch {
				// If URL construction fails, keep the event but don't parse the URL
				return event
			}
		},
		integrations: [
			browserTracingIntegration({
				useEffect,
				useLocation,
				useMatches,
			}),
			browserProfilingIntegration(),
		],

		tracesSampleRate: 1,

		profilesSampleRate: 1,

		// These rates apply once Replay starts. Earlier errors have no recording.
		replaysSessionSampleRate: 0.1,
		replaysOnErrorSampleRate: 1.0,
	})

	void import('./replay.client.ts')
		.then(({ startReplay }) => startReplay())
		.catch((error: unknown) => {
			captureException(error, { tags: { integration: 'Replay' } })
		})
}
