import { setupI18n, type I18n } from '@lingui/core'
import { messages } from './locales/en.ts'

export const uiLocale = 'en-US'
export const pseudoCookie = 'jdg-ui-pseudo'

const english = setupI18n({
	locale: 'en',
	locales: uiLocale,
	messages: { en: messages },
})
let pseudoCatalog: Promise<I18n> | undefined
let browserCatalog: I18n | undefined

// The standalone HTTP server and the Vite server bundle load separate copies
// of this module. They share the request lookup, never an active locale.
const requestCatalogKey = Symbol.for('jdg.uiI18n.requestCatalog')
export const requestCatalogContext = globalThis as typeof globalThis & {
	[requestCatalogKey]?: () => I18n | undefined
}

export function setRequestCatalogLookup(lookup: () => I18n | undefined) {
	requestCatalogContext[requestCatalogKey] = lookup
}

export function loadPseudoCatalog() {
	return (pseudoCatalog ??= import('./locales/pseudo.ts').then(({ messages }) =>
		setupI18n({ locale: 'en', locales: uiLocale, messages: { en: messages } }),
	))
}

export async function prepareBrowserCatalog() {
	if (
		import.meta.env.DEV &&
		document.documentElement.dataset.uiMode === 'pseudo'
	) {
		browserCatalog = await loadPseudoCatalog()
	}
}

function activePseudoCatalog() {
	return typeof document === 'undefined'
		? requestCatalogContext[requestCatalogKey]?.()
		: browserCatalog
}

export function isPseudoUi() {
	return activePseudoCatalog() !== undefined
}

export function getUiCatalog() {
	return activePseudoCatalog() ?? english
}

export const i18n = {
	_(...args: Parameters<I18n['_']>) {
		return getUiCatalog()._(...args)
	},
}
