/**
 * This file contains utilities for using client hints for user preference which
 * are needed by the server, but are only known by the browser.
 */
import { getHintUtils } from '@epic-web/client-hints'
import {
	clientHint as colorSchemeHint,
	subscribeToSchemeChange,
} from '@epic-web/client-hints/color-scheme'
import { clientHint as timeZoneHint } from '@epic-web/client-hints/time-zone'
import * as React from 'react'
import { useRevalidator } from 'react-router'
import { useOptionalRequestInfo, useRequestInfo } from './request-info.ts'
import { useOptionalUser } from './user.ts'

const hintsUtils = getHintUtils({
	theme: colorSchemeHint,
	timeZone: timeZoneHint,
	// add other hints here
})

export const { getHints } = hintsUtils

// Only signed-in editors need the server to render in their local time zone.
// Save it for a subsequent login without reloading the public page.
const publicHintCheck = `
if (navigator.cookieEnabled) {
	document.cookie = "${timeZoneHint.cookieName}=" + encodeURIComponent(${timeZoneHint.getValueCode}) + "; Max-Age=31536000; SameSite=Lax; Path=/";
}
${getHintUtils({ theme: colorSchemeHint }).getClientHintCheckScript()}`

/**
 * @returns an object with the client hints and their values
 */
export function useHints() {
	const requestInfo = useRequestInfo()
	return requestInfo.hints
}

export function useOptionalHints() {
	const requestInfo = useOptionalRequestInfo()
	return requestInfo?.hints
}

export function ClientHintCheck({ nonce }: { nonce: string }) {
	const user = useOptionalUser()
	const { revalidate } = useRevalidator()
	React.useEffect(
		() => subscribeToSchemeChange(() => revalidate()),
		[revalidate],
	)

	return (
		<script
			nonce={nonce}
			dangerouslySetInnerHTML={{
				__html: user ? hintsUtils.getClientHintCheckScript() : publicHintCheck,
			}}
		/>
	)
}
