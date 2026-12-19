import { addIntegration, replayIntegration } from '@sentry/remix'

export function startReplay() {
	addIntegration(replayIntegration())
}
