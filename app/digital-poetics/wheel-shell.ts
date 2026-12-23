import { subscribeToSchemeChange } from '@epic-web/client-hints/color-scheme'
import { applyClientThemePreference } from '#app/utils/theme.client.ts'

const theme = document.querySelector<HTMLSelectElement>('#wheel-theme')
if (theme) {
	theme.disabled = false
	function syncPreviews() {
		const dark = document.documentElement.classList.contains('dark')
		for (const img of document.querySelectorAll<HTMLImageElement>(
			'img[data-preview-light]',
		)) {
			const src = dark ? img.dataset.previewDark : img.dataset.previewLight
			if (src && img.getAttribute('src') !== src) img.src = src
		}
	}
	theme.addEventListener('change', () => {
		const mode = theme.value
		if (mode === 'dark' || mode === 'light' || mode === 'system')
			applyClientThemePreference(mode)
		syncPreviews()
	})
	const syncSystemTheme = () => {
		if (theme.value === 'system') applyClientThemePreference('system')
		syncPreviews()
	}
	syncSystemTheme()
	subscribeToSchemeChange(syncSystemTheme)
}
