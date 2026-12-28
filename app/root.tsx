import { withSentry } from '@sentry/remix'
import { useCallback, useEffect, useState } from 'react'
import {
	data,
	Links,
	matchPath,
	Meta,
	NavLink,
	Outlet,
	Scripts,
	ScrollRestoration,
	useLoaderData,
	useLocation,
	useMatches,
	type ShouldRevalidateFunctionArgs,
} from 'react-router'
import { HoneypotProvider } from 'remix-utils/honeypot/react'
import { type Route } from './+types/root'
import appleTouchIconAssetUrl from './assets/favicons/apple-touch-icon.png'
import faviconAssetUrl from './assets/favicons/favicon.svg'
import { GeneralErrorBoundary } from './components/error-boundary.tsx'
import { Progress } from './components/progress-bar.tsx'
import { type Notifications } from './components/toaster.tsx'
import { Button, buttonVariants } from './components/ui/button.tsx'
import { Icon } from './components/ui/icon.tsx'
import { siteCopy } from './content/site-copy.ts'
import { getUiLocale, i18n, isPseudoUi } from './i18n/index.ts'
import { getSavedUiLocale } from './i18n/request.server.ts'
import {
	ThemeSwitch,
	themeIcons,
	themePreferences,
	type ThemePreference,
	useOptionalTheme,
} from './routes/resources+/theme-switch.tsx'
import tailwindStyleSheetUrl from './styles/tailwind.css?url'
import { getUserId, logout } from './utils/auth.server.ts'
import { ClientHintCheck, getHints } from './utils/client-hints.tsx'
import { prisma } from './utils/db.server.ts'
import { getEnv } from './utils/env.server.ts'
import { watchLanguagePicker } from './utils/header-pickers.ts'
import { watchHeaderVisibility } from './utils/header-visibility.ts'
import { honeypot } from './utils/honeypot.server.ts'
import { cn, combineHeaders, getDomainUrl } from './utils/misc.tsx'
import { useNonce } from './utils/nonce-provider.ts'
import { type Theme, getTheme } from './utils/theme.server.ts'
import { makeTimings, time } from './utils/timing.server.ts'
import { contactReceiptId, getToast, type Toast } from './utils/toast.server.ts'
import { useOptionalUser } from './utils/user.ts'

export const links: Route.LinksFunction = () => {
	return [
		{ rel: 'stylesheet', href: tailwindStyleSheetUrl },
		{
			rel: 'preload',
			href: '/fonts/antic_didone/regular.woff2',
			as: 'font',
			type: 'font/woff2',
			crossOrigin: 'anonymous',
		} as const,
		{
			rel: 'icon',
			href: '/favicon.ico',
			sizes: '48x48',
		},
		{ rel: 'icon', type: 'image/svg+xml', href: faviconAssetUrl },
		{ rel: 'apple-touch-icon', href: appleTouchIconAssetUrl },
		{
			rel: 'manifest',
			href: '/site.webmanifest',
			crossOrigin: 'use-credentials',
		} as const, // necessary to make typescript happy
	].filter(Boolean)
}

export async function loader({ request }: Route.LoaderArgs) {
	const ogURL = new URL(request.url)
	const timings = makeTimings('root loader')
	const userId = await time(() => getUserId(request), {
		timings,
		type: 'getUserId',
		desc: 'getUserId in root',
	})

	const user = userId
		? await time(
				() =>
					prisma.user.findUniqueOrThrow({
						select: {
							id: true,
							name: true,
							username: true,
							image: { select: { id: true } },
							roles: {
								select: {
									name: true,
									permissions: {
										select: { entity: true, action: true, access: true },
									},
								},
							},
						},
						where: { id: userId },
					}),
				{ timings, type: 'find user', desc: 'find user in root' },
			)
		: null
	if (userId && !user) {
		console.info('something weird happened')
		// something weird happened... The user is authenticated but we can't find
		// them in the database. Maybe they were deleted? Let's log them out.
		await logout({ request, redirectTo: '/' })
	}
	const { toast, headers: toastHeaders } = await time(() => getToast(request), {
		timings,
		type: 'getToast',
		desc: 'get toast in root',
	})
	const contactReceipt =
		ogURL.pathname === '/contact' &&
		ogURL.searchParams.get('sent') === '1' &&
		toast?.type === 'success' &&
		toast.id === contactReceiptId
	const honeyProps = await time(() => honeypot.getInputProps(), {
		timings,
		type: 'honeypot',
		desc: 'honeypot input props',
	})
	const hints = await time(() => getHints(request), {
		timings,
		type: 'client hints',
		desc: 'get client hints',
	})
	const origin = await time(() => getDomainUrl(request), {
		timings,
		type: 'domain',
		desc: 'get domain URL',
	})
	const theme = await time(() => getTheme(request), {
		timings,
		type: 'theme',
		desc: 'get theme preference',
	})
	const env = await time(() => getEnv(), {
		timings,
		type: 'env',
		desc: 'resolve public env',
	})

	return data(
		{
			user,
			requestInfo: {
				hints,
				origin,
				path: new URL(request.url).pathname,
				userPrefs: {
					theme,
				},
				ogURL,
			},
			ENV: env,
			savedUiLocale: getSavedUiLocale(request.headers.get('Cookie')),
			currentYear: new Date().getFullYear(),
			toast: contactReceipt ? null : toast,
			contactReceipt,
			honeyProps,
		},
		{
			headers: combineHeaders(
				{ 'Server-Timing': timings.toString() },
				toastHeaders,
			),
		},
	)
}

export const meta: Route.MetaFunction = ({ data }) => {
	const img =
		data?.requestInfo.hints.theme === 'dark'
			? '/img/jdg_primary_inverted.webp'
			: '/img/jdg_primary.webp'

	let ogURL, imgURL

	try {
		ogURL = data?.requestInfo.ogURL.toString()
		imgURL = ogURL ? new URL(img, ogURL).toString() : undefined
	} catch (error) {
		console.error(error)
	}

	const description = i18n._('{name}: {description}', {
		name: siteCopy.site.name,
		description: siteCopy.site.description,
	})
	return [
		{ title: siteCopy.site.name },
		{
			property: 'description',
			name: 'description',
			content: description,
		},
		{ property: 'og:title', name: 'og:title', content: siteCopy.site.name },
		{
			property: 'og:description',
			name: 'og:description',
			content: description,
		},
		{ property: 'og:type', name: 'og:type', content: 'website' },
		{ property: 'og:image', name: 'og:image', content: imgURL },
		{
			property: 'og:image:alt',
			name: 'og:image:alt',
			content: siteCopy.site.name,
		},
		{ property: 'og:url', name: 'og:url', content: ogURL },
		{
			property: 'twitter:card',
			name: 'twitter:card',
			content: 'summary_large_image',
		},
		// { name: 'twitter:creator', content: '@joshuagraber' },
		// { name: 'twitter:site', content: '@joshuagraber' },
		{
			name: 'twitter:title',
			property: 'twitter:title',
			content: siteCopy.site.name,
		},
		{
			name: 'twitter:description',
			property: 'twitter:description',
			content: description,
		},
		{ property: 'twitter:image', name: 'twitter:image', content: imgURL },
		{
			property: 'twitter:image:alt',
			name: 'twitter:image:alt',
			content: siteCopy.site.name,
		},
		{
			property: 'color-scheme',
			name: 'color-scheme',
			content: 'dark light',
		},
	]
}

export const headers: Route.HeadersFunction = ({ loaderHeaders }) => {
	const headers = {
		'Server-Timing': loaderHeaders.get('Server-Timing') ?? '',
	}
	return headers
}

export function shouldRevalidate({
	formMethod,
	formAction,
	currentUrl,
	nextUrl,
	defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
	if (defaultShouldRevalidate) return true
	if (formMethod && formMethod !== 'GET') return true
	if (formAction) return true
	if (currentUrl.pathname === nextUrl.pathname) return false
	return false
}

function useHeaderVisibility() {
	const [isVisible, setIsVisible] = useState(true)
	useEffect(() => watchHeaderVisibility(setIsVisible), [])

	return isVisible
}

// Direct anonymous documents only. Client navigations already own a React root.
function useStandalonePage() {
	const data = useLoaderData<typeof loader>()
	const matches = useMatches()
	const location = useLocation()
	if (
		!import.meta.env.SSR ||
		!import.meta.env.WHEEL_ISLAND_URL ||
		process.env.LIGHTWEIGHT_PUBLIC_PAGES === '0' ||
		!data ||
		data.user ||
		data.toast ||
		(data.ENV.SENTRY_DSN && !import.meta.env.WHEEL_MONITOR) ||
		new URLSearchParams(location.search).get('wheel') === 'router'
	)
		return null
	const route = matches.at(-1)?.id
	if (route === 'routes/experiments.wheel-poem') return 'editor'
	if (!import.meta.env.WHEEL_MONITOR) return null
	switch (route) {
		case 'routes/index':
			return 'home'
		case 'routes/writing':
			return 'writing'
		case 'routes/experiments._index':
			return 'index'
		case 'routes/experiments.mathews-algorithm':
			return 'editor'
		case 'routes/editing':
		case 'routes/software':
			return 'static'
		case 'routes/contact':
			return 'contact'
		case 'routes/fragments+/_index':
		case 'routes/fragments+/$slug':
		case 'routes/fragments+/$locale.$slug':
			return 'fragments'
	}
	return null
}

function Document({
	children,
	nonce,
	theme = 'light',
	env = {},
}: {
	children: React.ReactNode
	nonce: string
	theme?: Theme
	env?: Record<string, string>
}) {
	const standalone = useStandalonePage()
	const monitor =
		import.meta.env.SSR &&
		standalone &&
		env.SENTRY_DSN &&
		import.meta.env.WHEEL_MONITOR
	const configure =
		'window.ENV = ' + JSON.stringify(env).replaceAll('<', '\\u003c') + ';'
	const pseudo = isPseudoUi()
	const locale = getUiLocale()
	const allowIndexing = !pseudo && ENV.ALLOW_INDEXING !== 'false'
	return (
		<html
			lang={locale}
			dir="ltr"
			data-ui-locale={locale}
			data-ui-mode={pseudo ? 'pseudo' : undefined}
			className={`${theme} h-full overflow-x-hidden`}
		>
			<head>
				<meta charSet="utf-8" />
				{monitor && (
					<script
						nonce={nonce}
						data-errors={import.meta.env.WHEEL_ERRORS_URL}
						dangerouslySetInnerHTML={{ __html: configure + monitor }}
					/>
				)}
				<ClientHintCheck nonce={nonce} />
				<meta name="viewport" content="width=device-width,initial-scale=1" />
				{allowIndexing ? null : (
					<meta name="robots" content="noindex, nofollow" />
				)}
				<Meta />
				<Links nonce={nonce} />
				{standalone === 'editor' && (
					<script
						nonce={nonce}
						type="module"
						src={import.meta.env.WHEEL_ISLAND_URL}
					/>
				)}
			</head>
			<body className="bg-background text-foreground">
				{children}
				{import.meta.env.SSR && standalone ? (
					<script
						nonce={nonce}
						dangerouslySetInnerHTML={{ __html: import.meta.env.WHEEL_SHELL }}
					/>
				) : (
					<>
						<script
							nonce={nonce}
							dangerouslySetInnerHTML={{ __html: configure }}
						/>
						<ScrollRestoration nonce={nonce} />
						<Scripts nonce={nonce} />
					</>
				)}
			</body>
		</html>
	)
}

export function Layout({ children }: { children: React.ReactNode }) {
	// if there was an error running the loader, data could be missing
	const data = useLoaderData<typeof loader>()
	const nonce = useNonce()
	const theme = useOptionalTheme()

	return (
		<Document nonce={nonce} theme={theme} env={data?.ENV}>
			{children}
		</Document>
	)
}

function SiteLanguageSwitch({
	savedLocale,
}: {
	savedLocale: 'en' | 'es' | null
}) {
	const { pathname, search, hash } = useLocation()
	const locale = getUiLocale()
	const language = locale === 'es' ? 'Español' : 'English'
	useEffect(watchLanguagePicker, [pathname, search, hash])
	let returnSearch = search
	if (matchPath('/fragments', pathname)) {
		const params = new URLSearchParams(search)
		params.delete('lang')
		params.delete('skip')
		const query = params.toString()
		returnSearch = query ? `?${query}` : ''
	}
	return (
		<details id="site-language" className="group relative">
			<summary
				aria-label={i18n._('Site language: {language}', { language })}
				className={cn(
					buttonVariants({ variant: 'ghost', size: 'sm' }),
					'min-h-11 cursor-pointer list-none gap-1 [&::-webkit-details-marker]:hidden',
				)}
			>
				<span lang={locale}>{language}</span>
				<span aria-hidden="true">▾</span>
			</summary>
			<form
				method="post"
				action="/resources/ui-language"
				className="absolute right-0 z-10 mt-1 hidden min-w-max flex-col rounded-md border bg-popover p-1 text-popover-foreground shadow-md group-open:flex"
			>
				<input
					type="hidden"
					name="returnTo"
					value={pathname + returnSearch + hash}
				/>
				{(
					[
						{ value: 'auto', label: i18n._('Use browser language') },
						{ value: 'en', label: 'English' },
						{ value: 'es', label: 'Español' },
					] as const
				).map(({ value, label }) => {
					const selected = value === (savedLocale ?? 'auto')
					return (
						<Button
							key={value}
							type="submit"
							variant={selected ? 'secondary' : 'ghost'}
							className="min-h-11 justify-start whitespace-nowrap"
							name="language"
							value={value}
							lang={value === 'auto' ? undefined : value}
							aria-current={selected ? 'true' : undefined}
						>
							{label}
						</Button>
					)
				})}
			</form>
		</details>
	)
}

// The public header has no React client to mount the Radix menu.
function PublicThemeSwitch({ mode }: { mode: ThemePreference }) {
	return (
		<div id="wheel-theme" className="relative">
			<Button
				type="button"
				variant="ghost"
				size="icon"
				className="h-8 w-8 text-base font-normal text-foreground"
				aria-label={siteCopy.theme.change}
				aria-haspopup="menu"
				aria-controls="theme-options"
				aria-expanded="false"
				disabled
			>
				<Icon name={themeIcons[mode]} aria-hidden />
			</Button>
			<div
				id="theme-options"
				tabIndex={-1}
				role="menu"
				aria-label={siteCopy.theme.change}
				hidden
				className="absolute right-0 z-50 mt-1 min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md outline-none"
			>
				{themePreferences.map((preference) => (
					<Button
						type="button"
						variant="ghost"
						role="menuitemradio"
						aria-checked={mode === preference}
						key={preference}
						tabIndex={-1}
						value={preference}
						className="flex h-auto w-full justify-start gap-2 rounded-sm px-2 py-1.5 font-normal focus:bg-accent focus:text-accent-foreground aria-checked:text-primary"
					>
						<Icon name={themeIcons[preference]} aria-hidden />
						{siteCopy.theme[preference]}
					</Button>
				))}
			</div>
		</div>
	)
}

function NotificationOutlet({ toast }: { toast: Toast | null }) {
	// Routes that emit client-side toasts supply the listener immediately.
	// Keep it mounted across navigations once a notification has been shown.
	const routeListener = useMatches()
		.map(
			({ handle }) =>
				(handle as { Notifications?: typeof Notifications } | undefined)
					?.Notifications,
		)
		.find(Boolean)
	const [loaded, setLoaded] = useState(() => routeListener)
	const [failed, setFailed] = useState(false)
	const [pending, setPending] = useState<Toast[]>([])
	const onShown = useCallback((shown: Toast[]) => {
		setPending((queue) => queue.filter((toast) => !shown.includes(toast)))
	}, [])
	const Listener = loaded ?? routeListener

	useEffect(() => {
		if (!toast) return
		setPending((queue) =>
			queue.some(({ id }) => id === toast.id) ? queue : [...queue, toast],
		)
	}, [toast])

	const needsListener = pending.length > 0 && !Listener && !failed
	useEffect(() => {
		if (routeListener && !loaded) setLoaded(() => routeListener)
		if (!needsListener) return
		void import('./components/toaster.tsx').then(
			({ Notifications }) => setLoaded(() => Notifications),
			() => setFailed(true),
		)
	}, [needsListener, routeListener, loaded])

	if (Listener) return <Listener pending={pending} onShown={onShown} />
	if (failed)
		return pending.map((flash) => (
			<p key={flash.id} role="alert">
				{flash.title} {flash.description}
			</p>
		))
	return null
}

function App() {
	const data = useLoaderData<typeof loader>()
	const location = useLocation()
	const user = useOptionalUser()
	const isHeaderVisible = useHeaderVisibility()
	const standalone = useStandalonePage()

	const showFullName = location.pathname !== '/'
	const headerClassName = cn(
		'sticky top-0 z-30 border-b border-border/40 bg-background/90 backdrop-blur transition-transform duration-200 ease-out will-change-transform motion-reduce:transition-none',
		isHeaderVisible
			? 'translate-y-0'
			: '-translate-y-full [&:has(:focus-visible)]:translate-y-0',
	)
	const brandWrapperClass = cn(
		'relative inline-flex shrink-0 overflow-hidden whitespace-nowrap leading-[1.35] transition-[width] duration-300 ease-out',
		showFullName ? 'w-[3.5rem] sm:w-[14.5rem]' : 'w-[3.5rem]',
	)
	const collapsedLabelClass = cn(
		'transition-opacity duration-200 ease-out',
		showFullName ? 'opacity-100 sm:opacity-0' : 'opacity-100',
	)
	const expandedLabelClass = cn(
		'absolute left-0 transition-opacity duration-200 ease-out',
		showFullName ? 'opacity-0 sm:opacity-100' : 'opacity-0',
	)

	return (
		<>
			<NotificationOutlet toast={data.toast} />
			{import.meta.env.WHEEL_MONITOR && data.toast && (
				<noscript>
					<p role="status" className="container py-4">
						<strong>{data.toast.title}</strong> {data.toast.description}
					</p>
				</noscript>
			)}
			<div className="flex min-h-screen flex-col justify-between">
				<header data-site-header="" className={headerClassName}>
					<div className="container py-6">
						<nav className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-4 lg:grid-cols-[auto_1fr_auto] lg:gap-x-8">
							<div>
								<NavLink
									aria-label={siteCopy.site.name}
									className={({ isActive }) =>
										`text-body-lg no-underline focus:underline md:text-body-xl hover:underline${isActive ? ' ' + 'text-secondary-foreground' : ''}`
									}
									to="/"
								>
									<span className={brandWrapperClass}>
										<span className={collapsedLabelClass}>
											{siteCopy.site.shortName}
										</span>
										<span className={expandedLabelClass}>
											{siteCopy.site.name}
										</span>
									</span>
								</NavLink>
							</div>
							<div className="col-span-2 row-start-2 text-sm lowercase leading-loose lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:text-right [&>*]:no-underline">
								<NavLink
									className={({ isActive }) =>
										cn(
											'no-underline hover:underline focus:underline md:text-body-md',
											isActive && 'text-secondary-foreground',
										)
									}
									to="/fragments"
								>
									{siteCopy.nav.fragments}
								</NavLink>{' '}
								/{' '}
								<NavLink
									className={({ isActive }) =>
										cn(
											'no-underline hover:underline focus:underline md:text-body-md',
											isActive && 'text-secondary-foreground',
										)
									}
									to="/experiments"
								>
									{siteCopy.nav.experiments}
								</NavLink>{' '}
								/{' '}
								<NavLink
									className={({ isActive }) =>
										cn(
											'no-underline hover:underline focus:underline md:text-body-md',
											isActive && 'text-secondary-foreground',
										)
									}
									to="/writing"
								>
									{siteCopy.nav.writing}
								</NavLink>{' '}
								/{' '}
								<NavLink
									className={({ isActive }) =>
										cn(
											'no-underline hover:underline focus:underline md:text-body-md',
											isActive && 'text-secondary-foreground',
										)
									}
									to="/software"
								>
									{siteCopy.nav.software}
								</NavLink>{' '}
								/{' '}
								<NavLink
									className={({ isActive }) =>
										cn(
											'no-underline hover:underline focus:underline md:text-body-md',
											isActive && 'text-secondary-foreground',
										)
									}
									to="/editing"
								>
									{siteCopy.nav.editing}
								</NavLink>{' '}
								/{' '}
								<NavLink
									className={({ isActive }) =>
										cn(
											'no-underline hover:underline focus:underline md:text-body-md',
											isActive && 'text-secondary-foreground',
										)
									}
									to="contact"
								>
									{siteCopy.nav.contact}
								</NavLink>
								{user?.roles.some(({ name }) => name === 'admin') && (
									<>
										{' '}
										/{' '}
										<NavLink
											className={({ isActive }) =>
												cn(
													'no-underline hover:underline focus:underline md:text-body-md',
													isActive && 'text-secondary-foreground',
												)
											}
											to="/admin"
										>
											{siteCopy.nav.admin}
										</NavLink>
									</>
								)}
							</div>
							<div className="col-start-2 row-start-1 flex items-center gap-1 lg:col-start-3">
								<SiteLanguageSwitch savedLocale={data.savedUiLocale} />
								{standalone ? (
									<PublicThemeSwitch
										mode={data.requestInfo.userPrefs.theme ?? 'system'}
									/>
								) : (
									<ThemeSwitch
										align="end"
										side="bottom"
										userPreference={data.requestInfo.userPrefs.theme}
									/>
								)}
							</div>
						</nav>
					</div>
				</header>

				<div className="flex-1">
					<Outlet context={standalone} />
				</div>

				<footer className="container py-8 text-left text-sm text-muted-foreground">
					{i18n._('© {name} {year}', {
						name: siteCopy.site.name,
						year: data.currentYear,
					})}
				</footer>
			</div>
			<Progress />
		</>
	)
}

function AppWithProviders() {
	const data = useLoaderData<typeof loader>()
	return (
		<HoneypotProvider {...data.honeyProps}>
			<App />
		</HoneypotProvider>
	)
}

export default withSentry(AppWithProviders)

// this is a last resort error boundary. There's not much useful information we
// can offer at this level.
export const ErrorBoundary = GeneralErrorBoundary
