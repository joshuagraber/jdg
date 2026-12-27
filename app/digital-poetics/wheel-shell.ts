import { subscribeToSchemeChange } from '@epic-web/client-hints/color-scheme'
import { watchLanguagePicker, watchPicker } from '#app/utils/header-pickers.ts'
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

watchLanguagePicker()
const theme = document.querySelector<HTMLElement>('#wheel-theme')
if (theme) {
	const trigger = theme.querySelector('button')!
	const menu = theme.querySelector<HTMLElement>('[role="menu"]')!
	const items = menu.querySelectorAll('button')
	const current = () =>
		menu.querySelector<HTMLButtonElement>('[aria-checked="true"]')!
	function setOpen(open: boolean) {
		if (menu.hidden === !open) return
		menu.hidden = !open
		trigger.setAttribute('aria-expanded', String(open))
	}
	watchPicker(theme, trigger, setOpen)
	trigger.disabled = false
	trigger.addEventListener('click', (event) => {
		setOpen(menu.hidden)
		if (!menu.hidden) {
			const target = event.detail === 0 ? current() : menu
			target.focus({ preventScroll: true })
		}
	})
	menu.addEventListener('keydown', (event) => {
		if (event.key === 'Tab' && event.shiftKey) {
			event.preventDefault()
			setOpen(false)
			trigger.focus()
		}
	})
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
	for (const item of items) {
		item.addEventListener('click', () => {
			const mode = item.value
			if (mode !== 'dark' && mode !== 'light' && mode !== 'system') return
			current().setAttribute('aria-checked', 'false')
			item.setAttribute('aria-checked', 'true')
			trigger.replaceChildren(item.querySelector('svg')!.cloneNode(true))
			applyClientThemePreference(mode)
			syncPreviews()
			setOpen(false)
			trigger.focus({ preventScroll: true })
		})
	}
	const syncSystemTheme = () => {
		if (current().value === 'system') applyClientThemePreference('system')
		syncPreviews()
	}
	syncSystemTheme()
	subscribeToSchemeChange(syncSystemTheme)
}
