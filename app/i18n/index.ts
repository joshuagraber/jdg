import { type AsyncLocalStorage } from 'node:async_hooks'
import { setupI18n, type I18n } from '@lingui/core'
import { messages } from './locales/en.ts'

export const uiLocale = 'en-US'
export const pseudoCookie = 'jdg-ui-pseudo'
export const uiLanguageCookie = 'jdg-ui-language'
export type UiLocale = 'en' | 'es'
export type UiMode = UiLocale | 'pseudo'

type ActiveUi = { mode: UiMode; catalog: I18n }

const english = setupI18n({
	locale: 'en',
	locales: uiLocale,
	messages: { en: messages },
})
let pseudoCatalog: Promise<I18n> | undefined
let spanishCatalog: Promise<I18n> | undefined
let browserUi: ActiveUi | undefined

// The standalone HTTP server and the Vite server bundle share the same
// request-local storage even when they load separate module copies.
export const requestCatalogKey = Symbol.for('jdg.uiI18n.requestCatalog')
export const requestCatalogContext = globalThis as typeof globalThis & {
	[requestCatalogKey]?: AsyncLocalStorage<ActiveUi>
}

export function loadUiCatalog(mode: UiMode) {
	if (mode === 'en') return english
	if (mode === 'es') {
		return (spanishCatalog ??= import('./locales/es.ts').then(({ messages }) =>
			setupI18n({ locale: 'es', messages: { es: messages } }),
		))
	}
	return (pseudoCatalog ??= import('./locales/pseudo.ts').then(({ messages }) =>
		setupI18n({ locale: 'en', locales: uiLocale, messages: { en: messages } }),
	))
}

export async function prepareBrowserCatalog() {
	const { uiMode, uiLocale } = document.documentElement.dataset
	const mode = import.meta.env.DEV && uiMode === 'pseudo' ? 'pseudo' : uiLocale
	if (mode === 'es' || mode === 'pseudo') {
		browserUi = { mode, catalog: await loadUiCatalog(mode) }
	}
}

function activeUi() {
	return typeof document === 'undefined'
		? requestCatalogContext[requestCatalogKey]?.getStore()
		: browserUi
}

export function isPseudoUi() {
	return activeUi()?.mode === 'pseudo'
}

export function getUiLocale(): UiLocale {
	return activeUi()?.mode === 'es' ? 'es' : 'en'
}

export function getUiFormatLocale() {
	return getUiLocale() === 'es' ? 'es' : uiLocale
}

export function getUiCatalog() {
	return activeUi()?.catalog ?? english
}

export const i18n = {
	_(...args: Parameters<I18n['_']>) {
		return getUiCatalog()._(...args)
	},
}
