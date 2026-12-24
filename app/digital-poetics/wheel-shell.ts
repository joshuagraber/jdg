import { subscribeToSchemeChange } from '@epic-web/client-hints/color-scheme'
import { watchHeaderVisibility } from '#app/utils/header-visibility.ts'
import { applyClientThemePreference } from '#app/utils/theme.client.ts'

const header = document.querySelector('[data-site-header]')
if (header) {
	watchHeaderVisibility((visible) => {
		header.classList.toggle('translate-y-0', visible)
		header.classList.toggle('-translate-y-full', !visible)
		header.classList.toggle('[&:has(:focus-visible)]:translate-y-0', !visible)
	})
}

// The server supplies a UTC date even when scripting is disabled.
for (const time of document.querySelectorAll<HTMLTimeElement>(
	'time[data-date-locale]',
)) {
	const date = new Date(time.dateTime)
	if (!Number.isNaN(date.getTime())) {
		time.textContent = new Intl.DateTimeFormat(time.dataset.dateLocale, {
			dateStyle: 'long',
		}).format(date)
	}
}

const theme = document.querySelector<HTMLSelectElement>('#wheel-theme')
if (theme) {
	theme.disabled = false
	function syncPreviews() {
		const dark = document.documentElement.classList.contains('dark')
		for (const element of document.querySelectorAll<HTMLElement>(
			'[data-preview-light]',
		)) {
			const src = dark
				? element.dataset.previewDark
				: element.dataset.previewLight
			const attr = element instanceof HTMLSourceElement ? 'srcset' : 'src'
			if (src && element.getAttribute(attr) !== src)
				element.setAttribute(attr, src)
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
