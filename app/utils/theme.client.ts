import { type ThemePreference } from '#app/routes/resources+/theme-switch.tsx'

const THEME_COOKIE_NAME = 'en_theme'
const THEME_COOKIE_MAX_AGE = 31_536_000

export function applyClientThemePreference(theme: ThemePreference) {
	if (typeof document === 'undefined') return

	if (theme === 'system') {
		document.cookie = `${THEME_COOKIE_NAME}=; Max-Age=-1; Path=/`

		const systemPrefersDark = window.matchMedia(
			'(prefers-color-scheme: dark)',
		).matches
		document.documentElement.classList.toggle('dark', systemPrefersDark)
		document.documentElement.classList.toggle('light', !systemPrefersDark)
		return
	}

	document.cookie = `${THEME_COOKIE_NAME}=${theme}; Max-Age=${THEME_COOKIE_MAX_AGE}; Path=/`
	document.documentElement.classList.toggle('dark', theme === 'dark')
	document.documentElement.classList.toggle('light', theme === 'light')
}
