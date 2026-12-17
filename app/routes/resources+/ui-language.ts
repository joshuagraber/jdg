import { serialize } from 'cookie'
import { redirect, type ActionFunctionArgs } from 'react-router'
import { i18n, uiLanguageCookie } from '#app/i18n/index.ts'

const localOrigin = 'https://localhost'

export function loader() {
	return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}

function localReturnPath(value: FormDataEntryValue | null) {
	if (typeof value !== 'string' || !value.startsWith('/')) return '/'
	try {
		const { origin, pathname, search, hash } = new URL(value, localOrigin)
		if (origin === localOrigin && !pathname.startsWith('//')) {
			return pathname + search + hash
		}
	} catch {
		return '/'
	}
	return '/'
}

export async function action({ request }: ActionFunctionArgs) {
	const formData = await request.formData()
	const language = formData.get('language')
	if (language !== 'en' && language !== 'es' && language !== 'auto') {
		throw new Response(i18n._('Choose a supported language.'), { status: 400 })
	}
	return redirect(localReturnPath(formData.get('returnTo')), {
		status: 303,
		headers: {
			'Cache-Control': 'no-store',
			'Set-Cookie': serialize(
				uiLanguageCookie,
				language === 'auto' ? '' : language,
				{
					httpOnly: true,
					maxAge: language === 'auto' ? 0 : 31_536_000,
					path: '/',
					sameSite: 'lax',
					secure: new URL(request.url).protocol === 'https:',
				},
			),
		},
	})
}
