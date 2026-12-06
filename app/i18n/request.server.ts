import { AsyncLocalStorage } from 'node:async_hooks'
import { type I18n } from '@lingui/core'
import { parse } from 'cookie'
import {
	loadPseudoCatalog,
	pseudoCookie,
	setRequestCatalogLookup,
} from './index.ts'

const requestCatalog = new AsyncLocalStorage<I18n>()
setRequestCatalogLookup(() => requestCatalog.getStore())

export function allowsPseudoUi(mode: string) {
	return mode === 'development' || mode === 'test'
}

export function wantsPseudoUi(mode: string, cookie: string | undefined) {
	return allowsPseudoUi(mode) && parse(cookie ?? '')[pseudoCookie] === '1'
}

export async function withPseudoUi<T>(callback: () => T): Promise<Awaited<T>> {
	return await requestCatalog.run(await loadPseudoCatalog(), callback)
}
