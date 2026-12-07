import { AsyncLocalStorage } from 'node:async_hooks'
import { parse } from 'cookie'
import {
	loadUiCatalog,
	pseudoCookie,
	requestCatalogContext,
	requestCatalogKey,
	uiLanguageCookie,
	type UiLocale,
	type UiMode,
} from './index.ts'

const requestCatalog = (requestCatalogContext[requestCatalogKey] ??=
	new AsyncLocalStorage())

function parseUiLocale(value: string | undefined): UiLocale | null {
	return value === 'en' || value === 'es' ? value : null
}

export function getSavedUiLocale(cookie: string | null) {
	return parseUiLocale(parse(cookie ?? '')[uiLanguageCookie])
}

export function getRequestUiMode(
	mode: string,
	cookie: string | undefined,
	browserLocale: UiLocale,
): UiMode {
	const cookies = parse(cookie ?? '')
	if (
		(mode === 'development' || mode === 'test') &&
		cookies[pseudoCookie] === '1'
	) {
		return 'pseudo'
	}
	return parseUiLocale(cookies[uiLanguageCookie]) ?? browserLocale
}

export async function withUiMode<T>(
	mode: UiMode,
	callback: () => T,
): Promise<Awaited<T>> {
	return await requestCatalog.run(
		{ mode, catalog: await loadUiCatalog(mode) },
		callback,
	)
}

export function withPseudoUi<T>(callback: () => T) {
	return withUiMode('pseudo', callback)
}
