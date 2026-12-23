import { subscribeToSchemeChange } from '@epic-web/client-hints/color-scheme'
import { hydrateRoot } from 'react-dom/client'
import { prepareBrowserCatalog } from '#app/i18n/index.ts'
import { applyClientThemePreference } from '#app/utils/theme.client.ts'
import WheelApp from './WheelApp.tsx'

async function save(fields: Record<string, string>) {
	const response = await fetch('/resources/experiments/wheel-poem', {
		method: 'POST',
		body: new URLSearchParams(fields),
	})
	const result = response.ok ? await response.json() : null
	if (
		!result ||
		typeof result !== 'object' ||
		!('ok' in result) ||
		result.ok !== true
	) {
		throw new Error('Wheel poem persistence request failed')
	}
}

const theme = document.querySelector<HTMLSelectElement>('#wheel-theme')
if (theme) {
	theme.disabled = false
	theme.addEventListener('change', () => {
		const mode = theme.value
		if (mode === 'dark' || mode === 'light' || mode === 'system')
			applyClientThemePreference(mode)
	})
	const syncSystemTheme = () => {
		if (theme.value === 'system') applyClientThemePreference('system')
	}
	syncSystemTheme()
	subscribeToSchemeChange(syncSystemTheme)
}

const root = document.getElementById('wheel-poem-root')
if (root) {
	await prepareBrowserCatalog()
	hydrateRoot(
		root,
		<WheelApp onSave={(fields) => void save(fields).catch(console.error)} />,
	)
}
