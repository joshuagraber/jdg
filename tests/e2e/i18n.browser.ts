import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
	expect,
	test,
	type Page,
	type Request,
	type Response,
} from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { parse } from 'dotenv'
import { createCookieSessionStorage } from 'react-router'
import { parseString } from 'set-cookie-parser'
import { i18n, uiLanguageCookie } from '#app/i18n/index.ts'
import { withPseudoUi, withUiMode } from '#app/i18n/request.server.ts'
import { requireEmail } from '#tests/mocks/utils.ts'

const wheelIsland =
	process.env.WHEEL_ISLAND !== '0' &&
	process.env.LIGHTWEIGHT_PUBLIC_PAGES !== '0'
const lightweight = wheelIsland && process.env.WHEEL_ISLAND !== '1'

const pseudoCookie = { name: 'jdg-ui-pseudo', value: '1' }

async function signedSession(sessionId: string | number, url: string) {
	const { SESSION_SECRET } = parse(readFileSync('.env.example'))
	const sessions = createCookieSessionStorage({
		cookie: { name: 'en_session', secrets: [SESSION_SECRET!] },
	})
	const session = await sessions.getSession()
	session.set('sessionId', sessionId)
	const { name, value } = parseString(await sessions.commitSession(session), {
		decodeValues: false,
	})
	return { name, value, url }
}

async function createEditor(db: PrismaClient, username: string) {
	return db.user.create({
		data: {
			email: `${username}@example.test`,
			username,
			roles: {
				connectOrCreate: {
					where: { name: 'admin' },
					create: { name: 'admin' },
				},
			},
			sessions: { create: { expirationDate: new Date(Date.now() + 600_000) } },
		},
		select: { id: true, sessions: { select: { id: true } } },
	})
}

function fixtureDb(mode: 'development' | 'production') {
	return new PrismaClient({
		datasourceUrl: `file:${join(process.env.I18N_TEST_DIR!, `${mode}.sqlite`)}`,
	})
}

async function choosePublicTheme(
	page: Page,
	mode: 'light' | 'dark' | 'system',
) {
	await page.locator('#wheel-theme [aria-haspopup]').click()
	await page.locator(`#theme-options button[value="${mode}"]`).click()
	await expect(page.locator('#theme-options')).toBeHidden()
}

async function openHydratedPage(page: Page, path: string) {
	const theme = page.locator('nav button[aria-haspopup="menu"]')
	let staleDependency = false
	const onResponse = (response: Response) => {
		if (response.status() === 504 && response.url().includes('/deps/')) {
			staleDependency = true
		}
	}
	page.on('response', onResponse)
	try {
		for (let attempt = 0; attempt < 3; attempt++) {
			staleDependency = false
			const response = await page.goto(path, { waitUntil: 'networkidle' })
			expect(response?.status()).toBe(200)
			if (staleDependency) continue
			await theme.click()
			await expect(theme).toHaveAttribute('aria-expanded', 'true')
			await expect(page.getByRole('menu')).toBeVisible()
			await page.keyboard.press('Escape')
			await expect(theme).toHaveAttribute('aria-expanded', 'false')
			return
		}
	} finally {
		page.off('response', onResponse)
	}
	throw new Error(`Vite dependencies stayed stale when opening ${path}`)
}

test('English and pseudo documents use separate catalogs and hydrate with their original text', async ({
	browser,
	page,
	baseURL,
}, testInfo) => {
	const plainContext = await browser.newContext({
		baseURL,
		timezoneId: 'UTC',
		colorScheme: 'light',
	})
	const plainPage = await plainContext.newPage()
	try {
		await page.context().addCookies([{ ...pseudoCookie, url: baseURL! }])
		await page.setViewportSize({ width: 390, height: 844 })
		const [plain, pseudo] = await Promise.all([
			plainContext.request.get('/writing'),
			page.request.get('/writing'),
		])
		expect(plain.status()).toBe(200)
		expect(pseudo.status()).toBe(200)
		expect(await plain.text()).not.toContain('data-ui-mode="pseudo"')
		expect(await pseudo.text()).toContain('data-ui-mode="pseudo"')
		expect(pseudo.headers()['cache-control']).toContain('no-store')
		expect(pseudo.headers()['x-robots-tag']).toContain('noindex')
		// Warm Vite using the English context before measuring the pseudo flow.
		await openHydratedPage(plainPage, '/contact')
		await openHydratedPage(plainPage, '/fragments')
		await openHydratedPage(plainPage, '/writing')

		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error' && /hydrat/i.test(message.text())) {
				errors.push(message.text())
			}
		})
		await openHydratedPage(page, '/writing')
		await expect(
			plainPage.getByRole('heading', { name: 'Writing' }),
		).toBeVisible()
		await expect(page.getByRole('heading', { name: 'Writing' })).toHaveCount(0)
		await expect(page.locator('main a[href*="pitt.edu"]').first()).toBeVisible()
		await expect(
			page.locator('main a[href*="pitt.edu"]').first(),
		).not.toHaveText('University of Pittsburgh')
		const width = await page
			.locator('main header p')
			.first()
			.evaluate((element) => ({
				content: element.scrollWidth,
				container: element.clientWidth,
			}))
		expect(width.content).toBeLessThanOrEqual(width.container)

		const dataResponse = page.waitForResponse(
			(res) => new URL(res.url()).pathname === '/fragments.data',
		)
		await page.locator('nav a[href="/fragments"]').click()
		expect((await dataResponse).headers()['cache-control']).toContain(
			'no-store',
		)
		await expect(page).toHaveURL('/fragments')
		await page.locator('nav a[href="/contact"]').click()
		await expect(page).toHaveURL('/contact')
		await expect(page.locator('html')).toHaveAttribute('data-ui-mode', 'pseudo')
		await expect(page.getByRole('heading', { name: 'Say hello' })).toHaveCount(
			0,
		)

		const submit = page.getByRole('button', {
			name: await withPseudoUi(() => i18n._('Send message')),
		})
		await submit.click()
		const requiredError = await withPseudoUi(() => i18n._('Enter your name.'))
		await expect(
			page.getByText(requiredError, { exact: true }).first(),
		).toBeVisible()
		await page.locator('input[name="name"]').fill('I18n QA <0>text</0>')
		await page.locator('input[name="email"]').fill('sender@example.test')
		await page
			.locator('textarea[name="message"]')
			.fill('Email body for the localization check.')
		await submit.click()
		await expect(page).toHaveURL('/contact?sent=1')
		const sent = await withPseudoUi(() => i18n._('Message sent'))
		await expect(page.getByRole('heading', { name: sent })).toBeVisible()
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
		await page.reload()
		await expect(page.locator('main form')).toBeVisible()

		const email = await requireEmail(String(testInfo.config.metadata.recipient))
		expect(email.subject).toContain('I18n QA <0>text</0>')
		expect(email.subject).not.toContain('New Contact Form Submission')
		expect(email.text).toContain('Email body for the localization check.')
		expect(email.html).not.toContain('<0>text</0>')
		expect(errors).toEqual([])
	} finally {
		await plainContext.close()
	}
})

test('the root loader error keeps pseudo mode without root loader data', async ({
	page,
	baseURL,
}) => {
	await page.context().addCookies([
		{ ...pseudoCookie, url: baseURL! },
		// A number is invalid for Prisma's session ID and fails the root loader.
		await signedSession(1, baseURL!),
	])
	const result = await page.goto('/')
	expect(result?.status()).toBe(500)
	expect(result?.headers()['cache-control']).toContain('no-store')
	await expect(page.locator('html')).toHaveAttribute('data-ui-mode', 'pseudo')
	const fallback = await withPseudoUi(() => i18n._('Unknown Error'))
	await expect(page.getByText(fallback, { exact: true })).toBeVisible()
	await expect(page.locator('body')).not.toContainText('Invalid value provided')
})

test('pseudo mode stays active in a route error and is disabled on the production build', async ({
	page,
	baseURL,
}, testInfo) => {
	await page.context().addCookies([{ ...pseudoCookie, url: baseURL! }])
	const missing = await page.goto('/does-not-exist')
	expect(missing?.status()).toBe(404)
	await expect(page.locator('html')).toHaveAttribute('data-ui-mode', 'pseudo')
	await expect(page.getByText(/We can't find this page/i)).toHaveCount(0)

	const productionURL = String(testInfo.config.metadata.productionURL)
	await page.context().addCookies([{ ...pseudoCookie, url: productionURL }])
	const production = await page.goto(`${productionURL}/writing?wheel=router`)
	expect(production?.status()).toBe(200)
	await expect(page.locator('html')).not.toHaveAttribute(
		'data-ui-mode',
		'pseudo',
	)
	await expect(page.getByRole('heading', { name: 'Writing' })).toBeVisible()
	const productionData = page.waitForResponse(
		(res) => new URL(res.url()).pathname === '/fragments.data',
	)
	await page.locator('nav a[href="/fragments"]').click()
	expect((await productionData).status()).toBe(200)
	await expect(page.getByRole('heading', { name: 'Fragments' })).toBeVisible()
})

test('publication cards are in the document without browser preview requests', async ({
	page,
	browser,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const requests: string[] = []
	page.on('request', (request) => {
		if (new URL(request.url()).pathname === '/resources/link-preview')
			requests.push(request.url())
	})
	if (lightweight) {
		await page.goto(origin + '/writing')
		await expect(
			page.getByRole('button', { name: 'Change theme' }),
		).toBeEnabled()
		await expect(page.locator('script[src]')).toHaveCount(0)
	} else {
		await openHydratedPage(page, origin + '/writing')
	}
	await expect(
		page.getByText('Sample publication', { exact: true }),
	).toHaveCount(6)
	const noScript = await browser.newPage({ javaScriptEnabled: false })
	try {
		for (const [path, count] of [
			['/', 4],
			['/writing', 6],
		] as const) {
			await noScript.goto(origin + path)
			await expect(
				noScript.getByText('Sample publication', { exact: true }),
			).toHaveCount(count)
		}
	} finally {
		await noScript.close()
	}
	expect(requests).toEqual([])
})

test('a public visit records the local time zone without a document reload', async ({
	browser,
}, testInfo) => {
	const baseURL = String(testInfo.config.metadata.productionURL)
	const timezoneId = 'America/New_York'
	const context = await browser.newContext({
		baseURL,
		timezoneId,
		colorScheme: 'light',
	})
	try {
		const page = await context.newPage()
		let documents = 0
		page.on('request', (request) => {
			if (request.isNavigationRequest()) documents++
		})
		await openHydratedPage(page, '/writing?wheel=router')
		expect(documents).toBe(1)
		expect(await context.cookies()).toContainEqual(
			expect.objectContaining({
				name: 'CH-time-zone',
				value: encodeURIComponent(timezoneId),
			}),
		)
		await expect(page.locator('nav button svg use')).toBeVisible()
		await expect(
			page.getByRole('button', { name: 'Change theme' }),
		).toContainText('System')
		await page.emulateMedia({ colorScheme: 'dark' })
		await expect(page.locator('html')).toHaveClass(/\bdark\b/)
		expect(documents).toBe(1)
	} finally {
		await context.close()
	}
})

test('reading skips the menu and notifications until needed, and a slow menu respects focus', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const optionalAssets: string[] = []
	const menuScript = /\/assets\/theme-menu-.*\.js$/
	page.on('request', (request) => {
		const path = new URL(request.url()).pathname
		if (
			menuScript.test(path) ||
			/\/assets\/toaster-.*\.js$/.test(path) ||
			path.startsWith('/fonts/yantramanav/medium')
		) {
			optionalAssets.push(path)
		}
	})
	await page.goto(origin + '/writing?wheel=router', {
		waitUntil: 'networkidle',
	})
	expect(optionalAssets).toEqual([])
	const assets = await page.evaluate(() =>
		performance
			.getEntriesByType('resource')
			.map(({ name }) => new URL(name).pathname),
	)
	expect(assets.filter((path) => path.includes('/yantramanav/'))).toEqual([
		'/fonts/yantramanav/regular-latin.woff2',
	])
	expect(assets.filter((path) => path.includes('sprite-'))).toEqual([
		expect.stringContaining('/theme-sprite-'),
	])
	await expect(page.locator('nav button svg use')).toBeVisible()
	let release!: () => void
	const delayed = new Promise<void>((resolve) => {
		release = resolve
	})
	await page.route(menuScript, async (route) => {
		await delayed
		await route.continue()
	})
	try {
		const trigger = page.getByRole('button', { name: 'Change theme' })
		await trigger.press('ArrowDown')
		await expect(trigger).toHaveAttribute('aria-busy', 'true')
		await page.keyboard.press('Escape')
		await expect(trigger).toHaveAttribute('aria-busy', 'false')
		await trigger.press('Enter')
		await page.keyboard.press('Tab')
		await expect(trigger).not.toBeFocused()
		const downloaded = page.waitForResponse(menuScript)
		release()
		await (await downloaded).finished()
		await expect(trigger).toHaveAttribute('aria-busy', 'false')
		await expect(page.getByRole('menu')).toHaveCount(0)
		await trigger.press('Space')
		await expect(page.getByRole('menuitem', { name: 'System' })).toBeFocused()
		await page.keyboard.press('ArrowDown')
		await expect(page.getByRole('menuitem', { name: 'Light' })).toBeFocused()
		await page.keyboard.press('Escape')
		await expect(trigger).toBeFocused()
		expect(optionalAssets.filter((path) => path.endsWith('.js'))).toEqual([
			expect.stringContaining('/theme-menu-'),
		])
	} finally {
		release()
	}
})

test('a failed menu download still allows a theme change', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	await page.route(/\/assets\/theme-menu-.*\.js$/, (route) => route.abort())
	await page.goto(origin + '/writing?wheel=router', {
		waitUntil: 'networkidle',
	})
	const name = 'Change theme'
	const trigger = page.getByRole('button', { name })
	await trigger.focus()
	await expect(trigger).toBeFocused()
	await trigger.press('Enter')
	const select = page.getByRole('combobox', { name })
	await expect(select).toBeFocused()
	await select.selectOption({ label: 'Dark' })
	await expect(page.locator('html')).toHaveClass(/\bdark\b/)
	await expect
		.poll(
			async () =>
				(await page.context().cookies()).find(
					(cookie) => cookie.name === 'en_theme',
				)?.value,
		)
		.toBe('dark')
	await page.reload()
	await expect(page.locator('html')).toHaveClass(/\bdark\b/)
})

test('routes that send toasts on mount have a listener ready', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	await page.goto(origin + '/test/components')
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(3)
})

async function setFlash(page: Page, url: string, description: string) {
	const { SESSION_SECRET } = parse(readFileSync('.env.example'))
	const sessions = createCookieSessionStorage({
		cookie: { name: 'en_toast', secrets: [SESSION_SECRET!] },
	})

	const session = await sessions.getSession()
	session.flash('toast', { id: description, type: 'message', description })
	const { name, value } = parseString(await sessions.commitSession(session), {
		decodeValues: false,
	})
	await page.context().addCookies([{ name, value, url }])
}

test('a second flash during a slow notification download preserves both messages', async ({
	page,
}, testInfo) => {
	const url = String(testInfo.config.metadata.productionURL)
	const script = /\/assets\/toaster-.*\.js$/
	let release!: () => void
	const delayed = new Promise<void>((resolve) => {
		release = resolve
	})
	await page.route(script, async (route) => {
		await delayed
		await route.continue()
	})
	try {
		await setFlash(page, url, 'First notification')
		const loading = page.waitForRequest(script)
		await page.goto(url + '/writing', { waitUntil: 'domcontentloaded' })
		await loading
		await setFlash(page, url, 'Second notification')
		await page.getByRole('button', { name: 'Change theme' }).click()
		// Saving the preference revalidates the root loader without a reload.
		await page.getByRole('menuitem', { name: 'Dark' }).click()
		await expect
			.poll(async () =>
				(await page.context().cookies()).some(
					(cookie) => cookie.name === 'en_toast',
				),
			)
			.toBe(false)
	} finally {
		release()
	}
	const messages = page.locator('[data-sonner-toast]')
	await expect(messages).toHaveCount(2)
	await expect(messages.filter({ hasText: 'First notification' })).toHaveCount(
		1,
	)
	await expect(messages.filter({ hasText: 'Second notification' })).toHaveCount(
		1,
	)
})

test('header pickers dismiss outside, on Escape and when switching controls', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	await page.setViewportSize({ width: 390, height: 844 })
	for (const suffix of ['', '?wheel=router']) {
		await page.goto(origin + '/writing' + suffix, { waitUntil: 'networkidle' })
		const language = page.locator('nav summary')
		const options = page.locator('nav details form')
		const theme = page.getByRole('button', { name: 'Change theme' })
		const menu = page.getByRole('menu')
		await expect(page.locator('nav select')).toHaveCount(0)
		await expect(theme.locator('svg use')).toHaveAttribute('href', /#laptop$/)
		await language.click()
		await expect(options).toBeVisible()
		await page.locator('main h1').first().click()
		await expect(options).toBeHidden()
		await language.press('ArrowDown')
		await expect(
			page.getByRole('button', { name: 'Use browser language' }),
		).toBeFocused()
		await page.keyboard.press('End')
		await expect(page.getByRole('button', { name: 'Español' })).toBeFocused()
		await page.keyboard.press('Escape')
		await expect(options).toBeHidden()
		await expect(language).toBeFocused()
		await language.click()
		await theme.click()
		await expect(options).toBeHidden()
		await expect(menu).toBeVisible()
		const box = await menu.boundingBox()
		expect(box!.x).toBeGreaterThanOrEqual(0)
		expect(box!.x + box!.width).toBeLessThanOrEqual(390)
		await language.click()
		await expect(menu).toBeHidden()
		await expect(options).toBeVisible()
		await language.press('Shift+Tab')
		await expect(options).toBeHidden()
		await theme.click()
		await page.locator('main h1').first().click()
		await expect(menu).toBeHidden()
	}
})

test('lightweight theme menu works with the keyboard and keeps the selected icon', async ({
	page,
}, testInfo) => {
	test.skip(!lightweight)
	await page.goto(String(testInfo.config.metadata.productionURL) + '/writing')
	const trigger = page.getByRole('button', { name: 'Change theme' })
	const menu = page.getByRole('menu')
	await trigger.press('ArrowDown')
	await expect(
		page.getByRole('menuitemradio', { name: 'System' }),
	).toBeFocused()
	await page.keyboard.press('ArrowUp')
	await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toBeFocused()
	await page.keyboard.press('Enter')
	await expect(trigger).toBeFocused()
	await expect(trigger.locator('use')).toHaveAttribute('href', /#moon$/)
	await expect(menu).toBeHidden()
	await trigger.press('Space')
	await expect(
		page.getByRole('menuitemradio', { name: 'Dark', checked: true }),
	).toBeFocused()
	await page.keyboard.press('Escape')
	await expect(trigger).toBeFocused()
	await expect(menu).toBeHidden()
	await trigger.press('Enter')
	await page.keyboard.press('Tab')
	await expect(menu).toBeHidden()
	await page.reload()
	await expect(trigger.locator('use')).toHaveAttribute('href', /#moon$/)
	await expect(page.locator('html')).toHaveClass(/\bdark\b/)
})

test('theme choices persist on the writing page and system mode follows the browser', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	await page.goto(origin + '/writing?wheel=router', {
		waitUntil: 'networkidle',
	})
	const trigger = page.getByRole('button', { name: 'Change theme' })
	const html = page.locator('html')
	for (const choice of ['Dark', 'Light', 'System']) {
		await trigger.click()
		const response = page.waitForResponse(
			(response) =>
				response.request().method() === 'POST' &&
				new URL(response.url()).pathname === '/resources/theme-switch.data',
		)
		await page.getByRole('menuitem', { name: choice }).click()
		await expect(trigger).toContainText(choice)
		expect((await response).ok()).toBe(true)
		await page.reload({ waitUntil: 'networkidle' })
		await expect(trigger).toContainText(choice)
		await expect(html).toHaveClass(choice === 'Dark' ? /\bdark\b/ : /\blight\b/)
	}
	await page.emulateMedia({ colorScheme: 'dark' })
	await expect(html).toHaveClass(/\bdark\b/)
	const invalid = await page.request.post(origin + '/resources/theme-switch', {
		form: { theme: 'invalid' },
	})
	expect(invalid.status()).toBe(400)
	expect(invalid.headers()['set-cookie']).toBeUndefined()
})

test('switches the production UI language and keeps requests isolated', async ({
	browser,
}, testInfo) => {
	const baseURL = String(testInfo.config.metadata.productionURL)
	const spanish = await browser.newContext({
		baseURL,
		locale: 'en-US',
		viewport: { width: 390, height: 844 },
		hasTouch: true,
	})
	const english = await browser.newContext({ baseURL, locale: 'en-US' })
	try {
		const page = await spanish.newPage()
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if (message.type() === 'error' && /hydrat/i.test(message.text())) {
				errors.push(message.text())
			}
		})
		await page.goto('/writing?sample=1&wheel=router#recent-fragments')
		await expect(page.getByRole('heading', { name: 'Writing' })).toBeVisible()
		const switcher = page.locator('nav details > summary')
		await switcher.tap()
		const spanishOption = page.getByRole('button', { name: 'Español' })
		const bounds = await spanishOption.boundingBox()
		expect(bounds?.x).toBeGreaterThanOrEqual(0)
		expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390)
		await spanishOption.tap()
		const spanishTitle = await withUiMode('es', () => i18n._('Writing'))
		expect(spanishTitle).not.toBe('Writing')
		await expect(
			page.getByRole('heading', { name: spanishTitle }),
		).toBeVisible()
		await expect(page).toHaveURL(
			'/writing?sample=1&wheel=router#recent-fragments',
		)
		await expect(page.locator('html')).toHaveAttribute('lang', 'es')

		const [spanishDocument, englishDocument] = await Promise.all([
			spanish.request.get('/writing'),
			english.request.get('/writing'),
		])
		expect(spanishDocument.headers()['content-language']).toBe('es')
		expect(englishDocument.headers()['content-language']).toBe('en')
		expect(spanishDocument.headers()['vary']).toContain('Cookie')
		expect(englishDocument.headers()['vary']).toContain('Cookie')
		expect(spanishDocument.headers()['vary']).toContain('Accept-Language')
		expect(englishDocument.headers()['vary']).toContain('Accept-Language')
		expect(await spanishDocument.text()).toContain(`>${spanishTitle}</h1>`)
		expect(await englishDocument.text()).toContain('>Writing</h1>')

		await page.locator('nav a[href="/contact"]').click()
		const contactTitle = await withUiMode('es', () => i18n._('Say hello'))
		await expect(
			page.getByRole('heading', { name: contactTitle }),
		).toBeVisible()
		const writingData = page.waitForResponse(
			(response) => new URL(response.url()).pathname === '/writing.data',
		)
		await page.locator('nav a[href="/writing"]').click()
		const response = await writingData
		expect(response.headers()['vary']).toContain('Cookie')
		expect(response.headers()['vary']).toContain('Accept-Language')
		expect(response.headers()['content-language']).toBe('es')
		await switcher.tap()
		await page.getByRole('button', { name: 'English' }).tap()
		await expect(page.getByRole('heading', { name: 'Writing' })).toBeVisible()
		await expect(page).toHaveURL('/writing')
		await expect(page.locator('html')).toHaveAttribute('lang', 'en')
		const englishData = await english.request.get('/writing.data')
		expect(englishData.headers()['vary']).toContain('Cookie')
		expect(englishData.headers()['vary']).toContain('Accept-Language')
		expect(errors).toEqual([])
	} finally {
		await spanish.close()
		await english.close()
	}
})

test('the language switch works without JavaScript and keeps redirects local', async ({
	browser,
}, testInfo) => {
	const baseURL = String(testInfo.config.metadata.productionURL)
	const context = await browser.newContext({
		baseURL,
		javaScriptEnabled: false,
		locale: 'es-MX',
	})
	try {
		const page = await context.newPage()
		await page.goto('/contact?sample=1')
		await expect(page.locator('html')).toHaveAttribute('lang', 'es')
		const switcher = page.locator('nav details > summary')
		await switcher.click()
		await page.getByRole('button', { name: 'English' }).click()
		await expect(page).toHaveURL('/contact?sample=1')
		await expect(page.locator('html')).toHaveAttribute('lang', 'en')
		expect(
			(await context.cookies()).find(({ name }) => name === uiLanguageCookie),
		).toMatchObject({
			value: 'en',
			httpOnly: true,
			sameSite: 'Lax',
		})
		await switcher.click()
		await page.getByRole('button', { name: 'Use browser language' }).click()
		await expect(page).toHaveURL('/contact?sample=1')
		await expect(page.locator('html')).toHaveAttribute('lang', 'es')
		expect(
			(await context.cookies()).some(({ name }) => name === uiLanguageCookie),
		).toBe(false)
		const redirect = await context.request.post('/resources/ui-language', {
			form: { language: 'en', returnTo: 'https://example.test/' },
			maxRedirects: 0,
		})
		expect(redirect.status()).toBe(303)
		expect(redirect.headers().location).toBe('/')
		const invalid = await context.request.post('/resources/ui-language', {
			form: { language: 'bad', returnTo: '/' },
			maxRedirects: 0,
		})
		expect(invalid.status()).toBe(400)
		expect(invalid.headers()['set-cookie']).toBeUndefined()
	} finally {
		await context.close()
	}
})

test('negotiates the browser language by weight and localizes the production fallback', async ({
	request,
}, testInfo) => {
	const baseURL = String(testInfo.config.metadata.productionURL)
	for (const [accepted, expected] of [
		['en-US;q=0.6, es-MX;q=0.9', 'es'],
		['es-AR;q=0.5, en-GB;q=0.8', 'en'],
		['es-MX;q=1, es;q=0.9, en;q=0.95', 'es'],
		['en-US;q=1, en;q=0.9, es;q=0.95', 'en'],
		['es;q=0, *;q=1', 'en'],
		['fr-CA, de;q=0.8', 'en'],
	] as const) {
		const response = await request.get(`${baseURL}/missing-page`, {
			headers: { 'Accept-Language': accepted },
		})
		expect(response.status()).toBe(404)
		expect(response.headers()['content-language']).toBe(expected)
		expect(await response.text()).toContain(`lang="${expected}"`)
		if (expected === 'es') {
			const title = await withUiMode('es', () =>
				i18n._("We can't find this page:"),
			)
			expect(title).not.toBe("We can't find this page:")
			expect(await response.text()).toContain(title)
		}
	}
})

test('a fragment keeps its own language and content in the Spanish UI', async ({
	browser,
}, testInfo) => {
	const baseURL = String(testInfo.config.metadata.productionURL)
	const db = fixtureDb('production')
	const context = await browser.newContext({ baseURL, locale: 'es-MX' })
	try {
		const user = await createEditor(db, 'i18n-content-editor')
		const publishedAt = new Date('2026-01-01T12:00:00Z')
		const title = 'نص المؤلف'
		const content = 'كلمات المؤلف تبقى كما هي.'
		const englishPath = '/fragments/i18n-english-fragment'
		const slug = 'i18n-arabic-fragment'
		await db.language.create({
			data: { locale: 'ar', label: 'العربية', direction: 'rtl' },
		})
		const post = await db.post.create({
			data: {
				authorId: user.id,
				title: 'Source draft',
				slug: 'i18n-source-draft',
				content: 'Source content',
			},
		})
		const revision = await db.postRevision.create({
			data: {
				postId: post.id,
				locale: 'ar',
				sourceVersion: 1,
				title,
				slug,
				content:
					content +
					'\n\n::preview{url="' +
					englishPath +
					'" description="Author note"}',
				createdById: user.id,
			},
		})
		const englishRevision = await db.postRevision.create({
			data: {
				postId: post.id,
				locale: 'en',
				sourceVersion: 1,
				title: 'An English fragment',
				slug: 'i18n-english-fragment',
				content:
					'The original English text.\n\n![Fragment illustration](/favicons/android-chrome-192x192.png)',
				createdById: user.id,
			},
		})
		const release = await db.postRelease.create({
			data: {
				postId: post.id,
				createdById: user.id,
				entries: {
					create: [
						{
							locale: 'ar',
							revisionId: revision.id,
							required: false,
							publishedAt,
						},
						{
							locale: 'en',
							revisionId: englishRevision.id,
							required: false,
							publishedAt,
						},
					],
				},
			},
		})
		await db.postPublicationEvent.create({
			data: {
				postId: post.id,
				releaseId: release.id,
				effectiveAt: publishedAt,
				createdById: user.id,
			},
		})
		const page = await context.newPage()
		const url = `/fragments/ar/${slug}`
		const response = await page.goto(url)
		expect(response?.status()).toBe(200)
		expect(response?.headers()['content-language']).toBe('ar')
		await expect(page.locator('html')).toHaveAttribute('lang', 'es')
		const authoredBody = page
			.locator('[lang="ar"][dir="rtl"]')
			.getByText(content, { exact: true })
		await expect(authoredBody).toBeVisible()
		await expect(page.getByRole('heading', { name: title })).toHaveAttribute(
			'lang',
			'ar',
		)
		await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute(
			'href',
			`${baseURL}${url}`,
		)
		if (lightweight) {
			await expect(page.locator('script[src]')).toHaveCount(0)
			const preview = page.locator('.jdg-link-preview')
			await expect(preview).toContainText('An English fragment')
			await expect(preview).toContainText('Author note')
			const link = await db.homeLink.create({
				data: { section: 'writing', url: englishPath, position: -1 },
			})
			try {
				for (const javaScriptEnabled of [true, false]) {
					const reader = await browser.newPage({
						baseURL,
						locale: 'en-US',
						timezoneId: 'Pacific/Kiritimati',
						javaScriptEnabled,
					})
					try {
						const requests: string[] = []
						reader.on('request', (request) => {
							if (
								request.resourceType() === 'script' ||
								new URL(request.url()).pathname === '/resources/link-preview'
							)
								requests.push(request.url())
						})
						for (const [path, heading] of [
							['/', 'writing-heading'],
							['/writing', 'publications-heading'],
						] as const) {
							await reader.goto(path)
							const card = reader.locator(
								`section[aria-labelledby="${heading}"] a[href="${englishPath}"]`,
							)
							await expect(card).toContainText('An English fragment')
							const date = reader.locator(
								`section[aria-labelledby="fragments-heading"] a[href="${englishPath}"] time`,
							)
							await expect(date).toHaveText(
								javaScriptEnabled ? '2 January 2026' : '1 January 2026',
							)
							await expect(reader.locator('script[src]')).toHaveCount(0)
						}
						await reader.goto('/fragments')
						const article = reader.locator(`article a[href="${englishPath}"]`)
						await expect(article.locator('time')).toHaveText(
							javaScriptEnabled ? '2 January 2026' : '1 January 2026',
						)
						if (javaScriptEnabled) await choosePublicTheme(reader, 'dark')
						await article.click()
						await expect(reader).toHaveURL(englishPath)
						await expect(reader.locator('.jdg_typography time')).toHaveText(
							javaScriptEnabled ? '2 January 2026' : '1 January 2026',
						)
						await reader.locator(`.jdg_typography nav a[href="${url}"]`).click()
						await expect(reader).toHaveURL(url)
						await expect(reader.locator('.jdg-link-preview')).toContainText(
							'An English fragment',
						)
						await expect(reader.locator('h1')).toHaveAttribute('dir', 'rtl')
						if (javaScriptEnabled)
							await expect(reader.locator('html')).toHaveClass(/\bdark\b/)
						expect(requests).toEqual([])
					} finally {
						await reader.close()
					}
				}
			} finally {
				await db.homeLink.delete({ where: { id: link.id } })
			}
		}
		for (const path of ['/fragments', englishPath, url]) {
			await openHydratedPage(page, path + (lightweight ? '?wheel=router' : ''))
		}
		const englishResponse = await page.goto(englishPath)
		expect(englishResponse?.headers()['content-language']).toBe('en')
		await expect(page.locator('html')).toHaveAttribute('lang', 'es')
		await expect(
			page.locator('[lang="en"]').getByText('The original English text.'),
		).toBeVisible()

		// An image can finish before hydration attaches a load listener.
		const reader = await browser.newPage({ baseURL, javaScriptEnabled: false })
		try {
			await reader.goto(englishPath)
			const image = reader.getByAltText('Fragment illustration')
			await image.scrollIntoViewIfNeeded()
			await expect(image).toHaveJSProperty('naturalWidth', 192)
			await expect(image).toHaveCSS('opacity', '1')
		} finally {
			await reader.close()
		}
	} finally {
		await context.close()
		await db.$disconnect()
	}
})

test('fragment feeds follow the selected UI language and keep explicit links working', async ({
	browser,
}, testInfo) => {
	const baseURL = String(testInfo.config.metadata.productionURL)
	const db = fixtureDb('production')
	const spanish = await browser.newContext({ baseURL, locale: 'es-MX' })
	const unsupported = await browser.newContext({
		baseURL,
		locale: 'de-DE',
		timezoneId: 'UTC',
	})
	try {
		const spanishPage = await spanish.newPage()
		const noFragments = await withUiMode('es', () =>
			i18n._('No fragments have been published in this language yet.'),
		)
		expect((await spanishPage.goto('/fragments'))?.status()).toBe(200)
		await expect(
			spanishPage.getByText(noFragments, { exact: true }),
		).toBeVisible()
		expect((await spanishPage.goto('/'))?.status()).toBe(200)
		await expect(
			spanishPage
				.locator('section[aria-labelledby="fragments-heading"]')
				.getByText(noFragments, { exact: true }),
		).toBeVisible()
		expect((await spanishPage.goto('/writing'))?.status()).toBe(200)
		await expect(
			spanishPage
				.locator('section[aria-labelledby="fragments-heading"]')
				.getByText(noFragments, { exact: true }),
		).toBeVisible()

		const user = await createEditor(db, 'i18n-feed-editor')
		const publishedAt = new Date('2026-02-01T12:00:00Z')
		await Promise.all([
			db.language.upsert({
				where: { locale: 'es' },
				update: {},
				create: { locale: 'es', label: 'Español', direction: 'ltr' },
			}),
			db.language.upsert({
				where: { locale: 'fr' },
				update: {},
				create: { locale: 'fr', label: 'Français', direction: 'ltr' },
			}),
		])
		const post = await db.post.create({
			data: {
				authorId: user.id,
				title: 'Fixture English title',
				slug: 'fixture-english-fragment',
				content: 'Fixture English body.',
			},
		})
		const revisions = await Promise.all(
			[
				{
					locale: 'en',
					title: 'Fixture English title',
					slug: 'fixture-english-fragment',
					content: 'Fixture English body.',
				},
				{
					locale: 'es',
					title: 'Título de prueba en español',
					slug: 'fragmento-de-prueba',
					content: 'Contenido de prueba en español.',
				},
				{
					locale: 'fr',
					title: 'Titre français de test',
					slug: 'fragment-francais-test',
					content: 'Contenu français de test.',
				},
			].map(({ locale, title, slug, content }) =>
				db.postRevision.create({
					data: {
						postId: post.id,
						locale,
						title,
						slug,
						content,
						sourceVersion: 1,
						createdById: user.id,
					},
				}),
			),
		)
		const release = await db.postRelease.create({
			data: {
				postId: post.id,
				createdById: user.id,
				entries: {
					create: revisions.map((revision) => ({
						locale: revision.locale,
						revisionId: revision.id,
						required: false,
						publishedAt,
					})),
				},
			},
		})
		await db.postPublicationEvent.create({
			data: {
				postId: post.id,
				releaseId: release.id,
				effectiveAt: publishedAt,
				createdById: user.id,
			},
		})

		for (const path of ['/', '/writing']) {
			expect((await spanishPage.goto(path))?.status()).toBe(200)
			const fragments = spanishPage.locator(
				'section[aria-labelledby="fragments-heading"]',
			)
			const preview = fragments.locator(
				'a[href="/fragments/es/fragmento-de-prueba"]',
			)
			await expect(preview).toContainText('Título de prueba en español')
			await expect(preview.locator('..')).toHaveAttribute('lang', 'es')
			await expect(fragments.getByText('Fixture English title')).toHaveCount(0)
		}
		const selected = await spanishPage.goto('/fragments')
		expect(selected?.status()).toBe(200)
		expect(selected?.headers()['content-language']).toBe('es')
		await expect(
			spanishPage.getByRole('heading', { name: 'Título de prueba en español' }),
		).toBeVisible()
		await expect(
			spanishPage.getByText('Contenido de prueba en español.'),
		).toBeVisible()
		await expect(spanishPage.getByText('Fixture English title')).toHaveCount(0)
		expect(
			await spanishPage
				.locator('head link[rel="canonical"]')
				.getAttribute('href'),
		).toBe(`${baseURL}/fragments?lang=es`)
		await expect(spanishPage.locator('main header nav')).toHaveCount(0)

		const englishPage = await unsupported.newPage()
		await englishPage.goto('/')
		await expect(englishPage.locator('html')).toHaveAttribute('lang', 'en')
		await expect(
			englishPage.locator(
				'section[aria-labelledby="fragments-heading"] a[href="/fragments/fixture-english-fragment"]',
			),
		).toContainText('Fixture English title')
		const englishIndex = await englishPage.goto('/fragments')
		expect(englishIndex?.headers()['content-language']).toBe('en')
		await expect(
			englishPage.getByRole('heading', { name: 'Fixture English title' }),
		).toBeVisible()
		await expect(
			englishPage.getByText('1 February 2026', { exact: true }),
		).toBeVisible()

		const explicitFrench = await spanishPage.goto(
			'/fragments?lang=fr&top=1&skip=20&sample=1',
		)
		expect(explicitFrench?.status()).toBe(200)
		expect(explicitFrench?.headers()['content-language']).toBe('fr')
		await spanishPage.getByRole('link', { name: 'Primera página' }).click()
		await expect(spanishPage).toHaveURL('/fragments?lang=fr&top=1&sample=1')
		await expect(
			spanishPage.getByRole('heading', { name: 'Titre français de test' }),
		).toBeVisible()
		await spanishPage.goto('/fragments?lang=fr&top=1&skip=20&sample=1')
		await spanishPage.locator('nav details > summary').click()
		await spanishPage.getByRole('button', { name: 'Español' }).click()
		await expect(spanishPage).toHaveURL('/fragments?top=1&sample=1')
		await expect(
			spanishPage.getByRole('heading', { name: 'Título de prueba en español' }),
		).toBeVisible()
	} finally {
		await spanish.close()
		await unsupported.close()
		await db.$disconnect()
	}
})

test('the pseudo-localized editor keeps inputs and media dialog usable on phone and desktop', async ({
	page,
	baseURL,
}) => {
	const db = fixtureDb('development')
	const user = await createEditor(db, 'i18n-editor')
	try {
		const chooseImage = await withPseudoUi(() => i18n._('Choose image'))
		await page
			.context()
			.addCookies([
				{ ...pseudoCookie, url: baseURL! },
				await signedSession(user.sessions[0]!.id, baseURL!),
			])
		for (const width of [390, 1280]) {
			await page.setViewportSize({ width, height: 844 })
			await openHydratedPage(page, '/admin/fragments/create')
			await expect(page.getByRole('heading', { level: 1 })).toContainText('⟦')
			const title = page.locator('input[name="title"]')
			await expect(title).toHaveAccessibleName(/⟦/)
			await title.fill('Author-supplied title')
			await expect(title).toHaveValue('Author-supplied title')

			const assetButton = page.getByRole('button', {
				name: chooseImage,
				exact: true,
			})
			const dialog = page.getByRole('dialog')
			await expect(async () => {
				if (!(await dialog.isVisible())) await assetButton.click()
				await expect(dialog).toBeVisible({ timeout: 1000 })
			}).toPass({ timeout: 10_000 })
			await expect(dialog).toHaveAccessibleName(/⟦/)
			const bounds = await dialog.boundingBox()
			expect(bounds?.x).toBeGreaterThanOrEqual(0)
			expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
			await page.keyboard.press('Escape')
			await expect(dialog).toHaveCount(0)
			await expect(assetButton).toBeFocused()
		}
	} finally {
		await db.user.delete({ where: { id: user.id } })
		await db.$disconnect()
	}
})

test('the editor list and scheduled publication use the browser time zone across a date boundary', async ({
	browser,
}, testInfo) => {
	const baseURL = String(testInfo.config.metadata.productionURL)
	const db = fixtureDb('production')
	const user = await createEditor(db, 'i18n-timezone-editor')
	try {
		const scheduledAt = new Date('2099-12-06T00:15:00Z')
		const post = await db.post.create({
			data: {
				authorId: user.id,
				title: 'Timezone boundary',
				slug: 'timezone-boundary',
				content: 'Fixture',
				createdAt: new Date('2026-12-06T00:15:00Z'),
				publicationEvents: {
					create: { effectiveAt: scheduledAt, createdById: user.id },
				},
			},
		})
		for (const [timezoneId, expected, scheduledDate] of [
			['America/Los_Angeles', 'Created 05 Dec 2026', 'Dec 5, 2099'],
			['UTC', 'Created 06 Dec 2026', 'Dec 6, 2099'],
		] as const) {
			const context = await browser.newContext({ baseURL, timezoneId })
			try {
				await context.addCookies([
					await signedSession(user.sessions[0]!.id, baseURL),
					{ name: 'CH-time-zone', value: 'UTC', url: baseURL },
				])
				const page = await context.newPage()
				const errors: string[] = []
				page.on('pageerror', (error) => errors.push(error.message))
				page.on('console', (message) => {
					if (message.type() === 'error' && /hydrat/i.test(message.text())) {
						errors.push(message.text())
					}
				})
				const response = await page.goto('/admin/fragments', {
					waitUntil: 'commit',
				})
				expect(response?.status()).toBe(200)
				await expect(page.getByText(expected, { exact: true })).toBeVisible()
				const edit = `/admin/fragments/edit/${post.id}`
				const schedule = page.locator(
					`time[datetime="${scheduledAt.toISOString()}"]`,
				)
				await page.waitForLoadState('networkidle')
				const navigation = page.waitForResponse(
					(r) => new URL(r.url()).pathname === edit + '.data',
				)
				await page.locator(`a[href="${edit}"]`).click()
				await navigation
				await expect(schedule).toContainText(scheduledDate)
				await page.reload()
				await expect(schedule).toContainText(scheduledDate)
				expect(errors).toEqual([])
			} finally {
				await context.close()
			}
		}
	} finally {
		await db.postPublicationEvent.deleteMany({
			where: { createdById: user.id },
		})
		await db.user.delete({ where: { id: user.id } })
		await db.$disconnect()
	}
})

test('Wheel Poem preserves early typing and restores the same words after resizing', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const errors: string[] = []
	page.on('pageerror', (e) => errors.push(e.message))
	page.on('console', (m) => {
		if (m.type() === 'error') errors.push(m.text())
	})
	const url = origin + '/experiments/wheel-poem'
	const saveUrl = origin + '/resources/experiments/wheel-poem'
	const saves: Request[] = []
	page.on('request', (request) => {
		if (request.method() === 'POST' && request.url() === saveUrl)
			saves.push(request)
	})
	// Finish checking each save response before reloading its document.
	async function waitForSaves(count: number) {
		await expect.poll(() => saves.length).toBe(count)
		for (const request of saves.splice(0)) {
			const response = await request.response()
			expect(response?.ok()).toBe(true)
			expect(await response?.json()).toEqual({ ok: true })
		}
	}
	const text = Array.from({ length: 500 }, (_, index) => 'word' + index).join(
		' ',
	)
	const input = page.getByLabel('Your Text')
	const create = page.getByRole('button', { name: 'Create Wheel Poem' })
	const preview = page.locator('.dipo-text-preview__text')
	const segment = page.locator(
		'[data-wheel-index="0"] [data-segment-index="0"]',
	)
	let release!: () => void
	const delayed = new Promise<void>((resolve) => {
		release = resolve
	})
	await page.route(
		/\/assets\/(?:entry\.client|wheel-island)-.*\.js$/,
		async (route) => {
			await delayed
			await route.continue()
		},
	)
	try {
		await page.goto(url, { waitUntil: 'commit' })
		await input.fill(text)
		await expect(create).toBeDisabled()
	} finally {
		release()
	}
	await expect(create).toBeEnabled()
	await expect(input).toHaveValue(text)
	await create.click()
	await expect(page.locator('[data-segment-index]')).toHaveCount(100)
	const original = await preview.textContent()
	await segment.press('Enter')
	await page.getByRole('button', { name: 'Clockwise', exact: true }).click()
	await page.keyboard.press('Escape')
	await expect(segment).toBeFocused()
	await expect(preview).not.toHaveText(original!)
	const rotated = await preview.textContent()
	const session = await page.evaluate(() => {
		const sessions = JSON.parse(
			localStorage.getItem('wheel-poem-sessions')!,
		) as Array<{
			id: string
			text: string
			rotations: number[]
			wheelSize: number
		}>
		return sessions[0]!
	})
	expect(session.text).toBe(text)
	expect(session.rotations[0]).toBe(36)
	expect(session.wheelSize).toBe(300)
	const db = fixtureDb('production')
	try {
		await expect
			.poll(async () =>
				db.userCreatedWheelPoem.findUnique({
					where: { sessionId: session.id },
					select: { wheelSize: true, rotations: true },
				}),
			)
			.toEqual({ wheelSize: 300, rotations: JSON.stringify(session.rotations) })
		// Replay the initial save out of order, including a browser with a fast clock.
		const skewedId = session.id + '-clock-skew'
		async function postSave(time: number, rotated: boolean) {
			const response = await page.request.post(saveUrl, {
				form: {
					id: skewedId,
					text,
					rotations: JSON.stringify(
						rotated ? session.rotations : Array(10).fill(0),
					),
					wheelSize: rotated ? 300 : '',
					updatedAt: new Date(time).toISOString(),
				},
			})
			expect(response.ok()).toBe(true)
		}
		const fastClock = Date.now() + 60_000
		await postSave(fastClock, true)
		await postSave(fastClock - 1000, false)
		const stored = await db.userCreatedWheelPoem.findUniqueOrThrow({
			where: { sessionId: skewedId },
		})
		expect(stored.wheelSize).toBe(300)
		expect(stored.rotations).toBe(JSON.stringify(session.rotations))
	} finally {
		await db.$disconnect()
	}
	await waitForSaves(2)
	await page.setViewportSize({ width: 390, height: 844 })
	await page.reload()
	await page.locator('aside button').first().click()
	await expect(preview).toHaveText(rotated!)
	await page.getByRole('button', { name: 'Reset All' }).click()
	await expect(preview).toHaveText(original!)
	await page.getByRole('button', { name: 'New Text' }).click()
	await expect(input).toHaveValue('')
	await expect(create).toBeDisabled()

	await waitForSaves(1)

	// An admin resume link can open a session from a previous app version.
	await page.evaluate((saved) => {
		localStorage.setItem(
			'wheel-poem-sessions',
			JSON.stringify([{ ...saved, wheelSize: 388 }]),
		)
		localStorage.setItem('wheel-poem-pending-session-id', saved.id)
	}, session)
	await page.reload()
	await expect(page.locator('[data-wheel-index="0"]')).toHaveAttribute(
		'transform',
		/^rotate\(36,/,
	)
	await expect(preview).not.toHaveText(rotated!)
	await expect(preview).toHaveText(/^word254 /)
	await expect
		.poll(() =>
			page.evaluate(() =>
				localStorage.getItem('wheel-poem-pending-session-id'),
			),
		)
		.toBeNull()
	expect(errors).toEqual([])
})

test('Wheel Poem finishes a stalled rotation save after leaving the page', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const save = origin + '/resources/experiments/wheel-poem'
	const db = fixtureDb('production')
	try {
		for (const query of ['', '?wheel=router']) {
			await page.goto(origin + '/experiments/wheel-poem' + query)
			await page
				.getByLabel('Your Text')
				.fill(randomUUID() + ' A wheel of words.'.repeat(40))
			const created = page.waitForResponse(save)
			await page.getByRole('button', { name: 'Create Wheel Poem' }).click()
			const initial = await created
			expect(await initial.json()).toEqual({ ok: true })
			const sessionId = new URLSearchParams(initial.request().postData()!).get(
				'id',
			)!

			let release!: () => void
			const stalled = new Promise<void>((resolve) => {
				release = resolve
			})
			await page.route(
				save,
				async (route) => {
					await stalled
					await route.continue()
				},
				{ times: 1 },
			)
			const turning = page.waitForRequest(save)
			try {
				await page
					.locator('[data-wheel-index="0"] [data-segment-index="0"]')
					.press('Enter')
				await page
					.getByRole('button', { name: 'Clockwise', exact: true })
					.click()
				await turning
				await page.goto(origin + '/editing')
			} finally {
				release()
			}
			await expect
				.poll(async () => {
					const row = await db.userCreatedWheelPoem.findUniqueOrThrow({
						where: { sessionId },
					})
					return row.rotations
				})
				.toBe(JSON.stringify([36, 0, 0, 0, 0, 0, 0, 0, 0, 0]))
		}
	} finally {
		await db.$disconnect()
	}
})

test('Spanish Wheel Poem explains the JS requirement and supports touch rotation', async ({
	browser,
}, testInfo) => {
	const url =
		String(testInfo.config.metadata.productionURL) + '/experiments/wheel-poem'
	const plain = await browser.newPage({
		locale: 'es-MX',
		javaScriptEnabled: false,
	})
	try {
		await plain.goto(url)
		await expect(plain.locator('.dipo-text-input')).toContainText(
			'Activa JavaScript para crear un poema de ruedas.',
			{ useInnerText: true },
		)
		await expect(
			plain.getByRole('button', { name: 'Crear poema de ruedas' }),
		).toBeDisabled()
	} finally {
		await plain.close()
	}

	const page = await browser.newPage({
		locale: 'es-MX',
		hasTouch: true,
		viewport: { width: 390, height: 844 },
	})
	try {
		await page.goto(url)
		await page
			.getByLabel('Tu texto')
			.fill('El mar se mueve con la luna. '.repeat(40))
		await page.getByRole('button', { name: 'Crear poema de ruedas' }).tap()
		const svg = page.locator('.dipo-wheel-poem__svg')
		await svg.scrollIntoViewIfNeeded()
		const rect = (await svg.boundingBox())!
		await page.touchscreen.tap(
			rect.x + rect.width * 0.855,
			rect.y + rect.height * 0.61,
		)
		await expect(page.getByRole('dialog')).toBeVisible()
		await page
			.getByRole('button', { name: 'En sentido horario', exact: true })
			.tap()
		await expect(
			page.locator('[data-wheel-index][transform^="rotate(36,"]'),
		).toHaveCount(1)
	} finally {
		await page.close()
	}
})

test('Wheel Poem boots one client and keeps theme, language and navigation usable', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const url = origin + '/experiments/wheel-poem'
	const errors: string[] = []
	const scripts: string[] = []
	page.on('pageerror', (e) => errors.push(e.message))
	page.on('console', (m) => {
		if (m.type() === 'error') errors.push(m.text())
	})
	page.on('request', (r) => {
		if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname)
	})
	await page.goto(url)
	const input = page.getByLabel('Your Text')
	const create = page.getByRole('button', { name: 'Create Wheel Poem' })
	await input.fill('early draft')
	await expect(create).toBeEnabled()
	if (wheelIsland) {
		expect(scripts).toEqual([
			expect.stringMatching(/^\/assets\/wheel-island-.*\.js$/),
		])
		await choosePublicTheme(page, 'dark')
		await expect(page.locator('html')).toHaveClass(/\bdark\b/)
		await expect(input).toHaveValue('early draft')
		await page.reload()
		await expect(
			page.locator('#theme-options [aria-checked=true]'),
		).toHaveAttribute('value', 'dark')
		await choosePublicTheme(page, 'system')
		await expect(page.locator('html')).toHaveClass(/\blight\b/)
		await page.emulateMedia({ colorScheme: 'dark' })
		await expect(page.locator('html')).toHaveClass(/\bdark\b/)
		expect(await page.evaluate(() => document.cookie)).toContain(
			'CH-prefers-color-scheme=dark',
		)
		await page.emulateMedia({ colorScheme: 'light' })
		await expect(page.locator('html')).toHaveClass(/\blight\b/)
		await page.locator('nav summary').click()
		await page.getByRole('button', { name: 'Español' }).click()
		await expect(page.getByLabel('Tu texto')).toBeVisible()
		await page.locator('nav summary').click()
		await page.getByRole('button', { name: 'English' }).click()
		await expect(input).toBeVisible()
	} else {
		expect(scripts.some((s) => s.includes('wheel-island-'))).toBe(false)
	}
	await page.locator('nav a[href="/experiments"]').click()
	await expect(page).toHaveURL(origin + '/experiments')
	if (lightweight) {
		await choosePublicTheme(page, 'dark')
		const preview = page.locator('main a[href="/experiments/wheel-poem"] img')
		await expect(preview).toHaveJSProperty(
			'currentSrc',
			origin + '/img/wheel-poem-preview_dark.avif',
		)
		await expect(preview).toHaveJSProperty('naturalWidth', 480)
		await choosePublicTheme(page, 'light')
		await expect(preview).toHaveJSProperty(
			'currentSrc',
			origin + '/img/wheel-poem-preview_light.avif',
		)
		await page.emulateMedia({ reducedMotion: 'reduce' })
		await expect(preview).toHaveJSProperty(
			'currentSrc',
			origin + '/img/wheel-poem-preview_light.webp',
		)
		await page.locator('main a[href="/experiments/wheel-poem"]').click()
		await expect(page.getByRole('button', { name: 'Clear' })).toBeEnabled()
		await expect(
			page.locator('#theme-options [aria-checked=true]'),
		).toHaveAttribute('value', 'light')
		await page.goto(origin + '/experiments?wheel=router')
	}
	const themeMenu = page.locator('nav button[aria-haspopup="menu"]')
	await themeMenu.click()
	await expect(page.getByRole('menu')).toBeVisible()
	await page.keyboard.press('Escape')
	const documents: string[] = []
	page.on('request', (r) => {
		if (r.isNavigationRequest()) documents.push(r.url())
	})
	await page.locator('a[href="/experiments/wheel-poem"]').click()
	await input.fill('Poetry '.repeat(500))
	await create.click()
	await expect(page.locator('[data-segment-index]')).toHaveCount(100)
	await expect(themeMenu).toBeVisible()
	expect(documents).toEqual([])
	expect(errors).toEqual([])
})

test('Signed-in Wheel Poem retains the app shell', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const db = fixtureDb('production')
	const user = await createEditor(db, 'wheel-editor')
	try {
		await page
			.context()
			.addCookies([await signedSession(user.sessions[0]!.id, origin)])
		await page.goto(origin + '/experiments/wheel-poem')
		await expect(page.locator('nav a[href="/admin"]')).toBeVisible()
		await expect(page.locator('script[src*="wheel-island-"]')).toHaveCount(0)
		await page.locator('nav button[aria-haspopup="menu"]').click()
		await expect(page.getByRole('menu')).toBeVisible()
	} finally {
		await db.user.delete({ where: { id: user.id } })
		await db.$disconnect()
	}
})

test('Wheel Poem retains a local copy when the independent save fails', async ({
	page,
}, testInfo) => {
	test.skip(!wheelIsland, 'Requires the independent production build')
	const url =
		String(testInfo.config.metadata.productionURL) + '/experiments/wheel-poem'
	// With no client-hint reload the server assumes light mode.
	await page.addInitScript(() =>
		Object.defineProperty(navigator, 'cookieEnabled', { value: false }),
	)
	await page.emulateMedia({ colorScheme: 'dark' })
	await page.route('**/resources/experiments/wheel-poem', (route) =>
		route.fulfill({ json: { ok: false } }),
	)
	await page.goto(url)
	await expect(page.locator('html')).toHaveClass(/\bdark\b/)
	await page
		.getByLabel('Your Text')
		.fill('A local copy of my poem. '.repeat(24))
	const failed = page.waitForEvent(
		'console',
		(m) =>
			m.type() === 'error' &&
			m.text().includes('Wheel poem persistence request failed'),
	)
	await page.getByRole('button', { name: 'Create Wheel Poem' }).click()
	await failed
	const preview = page.locator('.dipo-text-preview__text')
	const original = await preview.textContent()
	await page.reload()
	await page.locator('aside button').first().click()
	await expect(preview).toHaveText(original!)
})

test('Wheel Poem cards follow the reader’s language and motion preference', async ({
	browser,
}, testInfo) => {
	const baseURL = String(testInfo.config.metadata.productionURL)
	const context = await browser.newContext({
		baseURL,
		locale: 'es-MX',
		colorScheme: 'light',
		reducedMotion: 'reduce',
	})
	try {
		await context.addCookies([
			{ name: 'en_theme', value: 'dark', url: baseURL },
		])
		const page = await context.newPage()
		const requests: string[] = []
		page.on('request', (request) => {
			if (request.url().includes('/wheel-poem-preview_'))
				requests.push(new URL(request.url()).pathname)
		})
		for (const path of ['/', '/experiments']) {
			await page.goto(path)
			const card = page.locator('main a[href="/experiments/wheel-poem"]')
			await expect(card).toContainText('Generador de poemas de ruedas')
			const image = card.locator('img')
			await expect(image).toHaveAttribute(
				'alt',
				'Vista previa de la interfaz del experimento de poema de ruedas',
			)
			await image.scrollIntoViewIfNeeded()
			await expect(image).toHaveJSProperty('naturalWidth', 480)
			await expect(image).toHaveJSProperty(
				'currentSrc',
				baseURL + '/img/wheel-poem-preview_dark.webp',
			)
		}
		expect([...new Set(requests)]).toEqual([
			'/img/wheel-poem-preview_dark.webp',
		])
	} finally {
		await context.close()
	}
})

test('Wheel Poem preserves pending notifications', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	await setFlash(page, origin, 'Wheel notification')
	await page.goto(origin + '/experiments/wheel-poem')
	await expect(page.locator('[data-sonner-toast]')).toContainText(
		'Wheel notification',
	)
	await expect(page.locator('script[src*="wheel-island-"]')).toHaveCount(0)
})

for (const javaScriptEnabled of [true, false]) {
	test(`Contact submits native documents with JavaScript ${javaScriptEnabled ? 'on' : 'off'}`, async ({
		browser,
	}, testInfo) => {
		test.skip(!lightweight, 'Requires lightweight public pages')
		const baseURL = String(testInfo.config.metadata.productionURL)
		const context = await browser.newContext({
			baseURL,
			javaScriptEnabled,
			locale: 'en-US',
			colorScheme: 'light',
		})
		try {
			const page = await context.newPage()
			if (!javaScriptEnabled) {
				await setFlash(page, baseURL, 'Unrelated notification')
				await page.goto('/')
				await expect(page.locator('noscript [role=status]')).toHaveText(
					'Unrelated notification',
				)
				await page.goto('/contact?sent=1')
				await expect(page.locator('main form')).toBeVisible()
			}
			const scripts: string[] = []
			page.on('request', (request) => {
				if (request.resourceType() === 'script') scripts.push(request.url())
			})
			await page.goto('/contact', { waitUntil: 'networkidle' })
			await expect(
				page.getByRole('heading', { name: 'Say hello' }),
			).toBeVisible()
			await expect(
				page.locator('script[src], link[rel="modulepreload"]'),
			).toHaveCount(0)
			expect(scripts).toEqual([])

			if (javaScriptEnabled) {
				await choosePublicTheme(page, 'dark')
				await expect(page.locator('html')).toHaveClass(/\bdark\b/)
				await page.reload()
				await expect(
					page.locator('#theme-options [aria-checked=true]'),
				).toHaveAttribute('value', 'dark')
			}
			await page.locator('nav details > summary').click()
			await page.getByRole('button', { name: 'Español' }).click()
			await expect(page).toHaveURL('/contact')
			await expect(page.locator('html')).toHaveAttribute('lang', 'es')
			await expect(page.getByRole('heading', { name: 'Saluda' })).toBeVisible()
			if (javaScriptEnabled)
				await expect(page.locator('html')).toHaveClass(/\bdark\b/)

			const form = page.locator('main form')
			const name = form.getByLabel('¿Cómo te llamas?')
			const email = form.getByLabel('¿Cuál es tu correo electrónico?')
			const message = form.getByLabel('¿De qué te gustaría hablar?')
			const submit = form.getByRole('button', { name: 'Enviar mensaje' })
			const sender = `Contact browser ${javaScriptEnabled ? 'JS on' : 'JS off'}`
			const body = `A message from ${sender}.`
			await expect(form).toHaveAttribute('method', /^post$/i)
			await expect(form).not.toHaveAttribute('novalidate', '')
			await expect(name).toHaveAttribute('required', '')
			await expect(email).toHaveAttribute('type', 'email')
			await expect(email).toHaveAttribute('required', '')
			await expect(message).toHaveAttribute('required', '')
			await expect(form.locator('input[name="name__confirm"]')).toHaveCount(1)
			await expect(form.locator('input[name="from__confirm"]')).not.toHaveValue(
				'',
			)
			await name.fill(sender)
			await message.fill(body)
			async function submitDocument() {
				const response = page.waitForResponse((res) => {
					const request = res.request()
					return (
						new URL(res.url()).pathname === '/contact' &&
						request.method() === 'POST' &&
						request.isNavigationRequest()
					)
				})
				await submit.click()
				return response
			}
			if (javaScriptEnabled) {
				await email.fill('invalid-email')
				expect(
					await email.evaluate(
						(element: HTMLInputElement) => element.validity.typeMismatch,
					),
				).toBe(true)
				// Bypass browser validation to exercise the server's validation and HTML response.
				await form.evaluate((element: HTMLFormElement) => {
					element.noValidate = true
				})
				expect((await submitDocument()).status()).toBe(400)
				await expect(
					page.getByText(
						'Introduce una dirección de correo electrónico válida.',
						{ exact: true },
					),
				).toBeVisible()
				await expect(name).toHaveValue(sender)
				await expect(email).toHaveValue('invalid-email')
				await expect(message).toHaveValue(body)
			}

			await page.waitForLoadState('networkidle')
			await expect(
				page.locator('script[src], link[rel="modulepreload"]'),
			).toHaveCount(0)
			expect(scripts).toEqual([])
			await email.fill('sender@example.test')
			const redirect = await submitDocument()
			expect([302, 303]).toContain(redirect.status())
			expect(redirect.headers().location).toBe('/contact?sent=1')
			await expect(page).toHaveURL('/contact?sent=1')
			const confirmation = page.locator('main')
			await expect(
				confirmation.getByRole('heading', { name: 'Mensaje enviado' }),
			).toBeVisible()
			await expect(page.locator('script[src]')).toHaveCount(0)
			expect(scripts).toEqual([])
			await expect(confirmation).toContainText(
				'Gracias por saludar. Te responderé lo antes posible.',
			)
			const recipient = String(testInfo.config.metadata.recipient)
			const delivered = await requireEmail(recipient)
			expect(delivered.subject).toContain(sender)
			expect(delivered.text).toContain(body)

			await page.reload()
			await expect(form).toBeVisible()
			await expect(
				confirmation.getByRole('heading', { name: 'Mensaje enviado' }),
			).toHaveCount(0)
			expect(await requireEmail(recipient)).toEqual(delivered)
			if (!javaScriptEnabled) {
				// The language can change between the POST and the receipt request.
				const formFields = await form.evaluate(
					(element: HTMLFormElement) =>
						Object.fromEntries(new FormData(element)) as Record<string, string>,
				)
				const sent = await page.request.post('/contact', {
					form: {
						...formFields,
						name: sender,
						email: 'sender@example.test',
						message: body,
					},
					maxRedirects: 0,
				})
				expect(sent.headers().location).toBe('/contact?sent=1')
				await context.addCookies([
					{ name: uiLanguageCookie, value: 'en', url: baseURL },
				])
				await page.goto('/contact?sent=1')
				await expect(
					page.getByRole('heading', { name: 'Message sent' }),
				).toBeVisible()
			} else {
				for (const spam of ['honeypot', 'suspicious content']) {
					await page.goto('/contact')
					await name.fill('Bot sender')
					await email.fill('sender@example.test')
					await message.fill(
						spam === 'honeypot'
							? 'A spam message.'
							: '<script>alert(1)</script>',
					)
					if (spam === 'honeypot') {
						await form
							.locator('input[name="name__confirm"]')
							.evaluate((element: HTMLInputElement) => {
								element.value = 'bot'
							})
					}
					expect((await submitDocument()).status()).toBe(400)
					expect(await requireEmail(recipient)).toEqual(delivered)
				}
			}
		} finally {
			await context.close()
		}
	})
}

test('Contact keeps a native POST pending, then recovers from a delivery failure', async ({
	page,
}, testInfo) => {
	test.skip(!lightweight, 'Requires lightweight public pages')
	const origin = String(testInfo.config.metadata.productionURL)
	const url = origin + '/contact'
	await page
		.context()
		.addCookies([{ name: uiLanguageCookie, value: 'es', url: origin }])
	await page.goto(url)
	const form = page.locator('main form')
	const name = form.getByLabel('¿Cómo te llamas?')
	const email = form.getByLabel('¿Cuál es tu correo electrónico?')
	const message = form.getByLabel('¿De qué te gustaría hablar?')
	const submit = form.getByRole('button', { name: 'Enviar mensaje' })
	const status = form.locator('[data-contact-pending]')
	const sender = `contact-fail-once-${randomUUID()}`
	const address = 'sender@example.test'
	const body = 'Contact delivery failure and retry check.'
	await name.fill(sender)
	await email.fill('invalid-email')
	await message.fill(body)

	let posts = 0
	let release!: () => void
	const delayed = new Promise<void>((resolve) => {
		release = resolve
	})
	await page.route(url, async (route) => {
		if (route.request().method() === 'POST') {
			posts++
			if (posts === 1) await delayed
		}
		await route.continue()
	})
	try {
		await submit.click()
		await expect(submit).toBeEnabled()
		await expect(status).toBeEmpty()
		expect(posts).toBe(0)

		await email.fill(address)
		const failed = page.waitForResponse(
			(response) =>
				response.url() === url && response.request().method() === 'POST',
		)
		// Locator assertions wait for navigation, so read the old document as it starts.
		const pending = await form.evaluate((element: HTMLFormElement) => {
			element.requestSubmit()
			// A previous link navigation may have been canceled by this POST.
			if ('navigation' in window && window.navigation instanceof EventTarget)
				window.navigation.dispatchEvent(new Event('navigateerror'))
			const status = element.querySelector<HTMLElement>('[role="status"]')
			const button = element.querySelector<HTMLButtonElement>(
				'button[type="submit"]',
			)
			let secondPrevented = false
			element.addEventListener(
				'submit',
				(event) => {
					secondPrevented = event.defaultPrevented
				},
				{ once: true },
			)
			element.requestSubmit()
			return {
				text: status?.textContent,
				visible: status?.checkVisibility({ checkVisibilityCSS: true }),
				disabled: button?.disabled,
				secondPrevented,
			}
		})
		await expect.poll(() => posts).toBe(1)
		expect(pending).toEqual({
			text: 'Enviando mensaje…',
			visible: true,
			disabled: true,
			secondPrevented: true,
		})

		release()
		expect((await failed).status()).toBe(500)
		await expect(form).toContainText(
			'No se pudo enviar tu mensaje en este momento. Inténtalo de nuevo.',
		)
		await expect(submit).toBeEnabled()
		await expect(name).toHaveValue(sender)
		await expect(email).toHaveValue(address)
		await expect(message).toHaveValue(body)

		// Simulate returning to a pending document without leaving a real POST open.
		await form.evaluate((element: HTMLFormElement) => {
			element.addEventListener('submit', (event) => event.preventDefault(), {
				once: true,
			})
			element.requestSubmit()
		})
		await expect(submit).toBeDisabled()
		await expect(status).toHaveText('Enviando mensaje…')
		// Playwright disables Chromium's back-forward cache by default.
		await page.evaluate(() =>
			window.dispatchEvent(
				new PageTransitionEvent('pageshow', { persisted: true }),
			),
		)
		await expect(submit).toBeEnabled()
		await expect(status).toBeEmpty()

		await submit.click()
		await expect(page).toHaveURL(url + '?sent=1')
		await expect(
			page.getByRole('heading', { name: 'Mensaje enviado' }),
		).toBeVisible()
		expect(posts).toBe(2)
	} finally {
		release()
	}
})

const publicPaths = [
	'/',
	'/writing',
	'/contact',
	'/fragments',
	'/editing',
	'/software',
	'/experiments',
	'/experiments/mathews-algorithm',
	'/experiments/wheel-poem',
]

test('public routes keep the app for forced, pending-notification, signed-in and client navigations', async ({
	page,
}, testInfo) => {
	test.skip(!lightweight, 'Requires lightweight public pages')
	const origin = String(testInfo.config.metadata.productionURL)
	await page.route('https://**', (route) => route.abort())
	for (const path of publicPaths) {
		await openHydratedPage(page, origin + path + '?wheel=router')
		await setFlash(page, origin, 'Notification on ' + path)
		await openHydratedPage(page, origin + path)
		await expect(page.locator('[data-sonner-toast]')).toContainText(
			'Notification on ' + path,
		)
	}

	await openHydratedPage(page, origin + '/writing?wheel=router')
	const data = page.waitForResponse(
		(response) => new URL(response.url()).pathname === '/contact.data',
	)
	await page.locator('nav a[href="/contact"]').click()
	expect((await data).status()).toBe(200)
	await expect(page.getByRole('heading', { name: 'Say hello' })).toBeVisible()
	await expect(page.getByRole('button', { name: 'Change theme' })).toBeVisible()

	const documents: string[] = []
	page.on('request', (request) => {
		if (request.isNavigationRequest()) documents.push(request.url())
	})
	await page.locator('header nav a[href="/"]').first().click()
	await expect(page.locator('#writing-heading')).toBeVisible()
	await expect(page.getByRole('button', { name: 'Change theme' })).toBeVisible()
	await page.locator('header nav a[href="/writing"]').click()
	await expect(page.getByRole('heading', { name: 'Writing' })).toBeVisible()
	await expect(page.getByRole('button', { name: 'Change theme' })).toBeVisible()
	await page.locator('header nav a[href="/fragments"]').click()
	await expect(page.locator('main h1')).toHaveText('Fragments')
	await expect(page.getByRole('button', { name: 'Change theme' })).toBeVisible()
	expect(documents).toEqual([])

	const db = fixtureDb('production')
	const user = await createEditor(db, 'contact-editor')
	try {
		await page
			.context()
			.addCookies([await signedSession(user.sessions[0]!.id, origin)])
		for (const path of publicPaths) {
			await openHydratedPage(page, origin + path)
			await expect(page.locator('nav a[href="/admin"]')).toBeVisible()
		}
	} finally {
		await db.user.delete({ where: { id: user.id } })
		await db.$disconnect()
	}
})

test('lightweight homepage and Writing keep local links usable and navigate without the router', async ({
	page,
	browser,
}, testInfo) => {
	test.skip(!lightweight, 'Requires lightweight public pages')
	const origin = String(testInfo.config.metadata.productionURL)
	const db = fixtureDb('production')
	const urls = [
		'/fragments/missing-home-fixture',
		'/editing?source=homepage-test',
	]
	const requests: string[] = []
	page.on('request', (request) => {
		if (
			request.resourceType() === 'script' ||
			request.url().includes('/resources/link-preview')
		)
			requests.push(request.url())
	})
	try {
		await db.homeLink.createMany({
			data: urls.map((url, i) => ({
				section: 'writing',
				url,
				position: -2 + i,
			})),
		})
		const noScript = await browser.newPage({ javaScriptEnabled: false })
		try {
			await noScript.goto(origin + '/writing')
			const cards = noScript.locator('#publications-heading + ul')
			for (const url of urls) {
				await expect(
					cards.getByRole('link', { name: url, exact: true }),
				).toHaveAttribute('href', url)
			}
			await noScript.locator('nav details > summary').click()
			await noScript.getByRole('button', { name: 'Español' }).click()
			await expect(noScript.locator('html')).toHaveAttribute('lang', 'es')
			await expect(noScript.locator('script[src]')).toHaveCount(0)
		} finally {
			await noScript.close()
		}
		await page.goto(origin + '/')
		for (const heading of ['writing-heading', 'publications-heading']) {
			const cards = page.locator(`section[aria-labelledby="${heading}"] ul`)
			for (const url of urls) {
				await expect(
					cards.getByRole('link', { name: url, exact: true }),
				).toHaveAttribute('href', url)
			}
			if (heading === 'writing-heading')
				await page.locator('main a[href="/writing"]').click()
		}
		await choosePublicTheme(page, 'dark')
		await expect(page.locator('html')).toHaveClass(/\bdark\b/)
		await page.locator('nav details > summary').click()
		await page.getByRole('button', { name: 'Español' }).click()
		await expect(page.locator('html')).toHaveAttribute('lang', 'es')
		await expect(page.locator('html')).toHaveClass(/\bdark\b/)
		await page.locator('header nav a[href="/contact"]').click()
		await expect(page.getByRole('heading', { name: 'Saluda' })).toBeVisible()
		await expect(page.locator('main form')).toBeVisible()
		expect(requests).toEqual([])
	} finally {
		await db.homeLink.deleteMany({
			where: { section: 'writing', url: { in: urls } },
		})
		await db.$disconnect()
	}
})

test('production chooses the client only for the intended documents', async ({
	page,
	request,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	for (const path of [
		...publicPaths,
		'/login',
		'/test/components',
		'/missing-page',
	]) {
		const response = await request.get(origin + path)
		expect(response.status(), path).toBe(path === '/missing-page' ? 404 : 200)
		const html = await response.text()
		const standalone =
			path === '/experiments/wheel-poem'
				? wheelIsland
				: lightweight && publicPaths.includes(path)
		expect(html.includes('__reactRouterContext'), path).toBe(!standalone)
		expect(html.includes('wheel-island-'), path).toBe(
			standalone && path.startsWith('/experiments/'),
		)
	}
	await openHydratedPage(page, '/editing')
	await openHydratedPage(page, origin + '/login')
})

test('Editing and Software keep their links, language and mobile header without hydration', async ({
	page,
	browser,
}, testInfo) => {
	test.skip(!lightweight, 'Requires lightweight public pages')
	const origin = String(testInfo.config.metadata.productionURL)
	const scripts: string[] = []
	page.on('request', (request) => {
		if (request.resourceType() === 'script' && request.url().startsWith(origin))
			scripts.push(request.url())
	})
	await page.route('https://**', (route) => route.abort())
	await page.setViewportSize({ width: 320, height: 650 })
	await page.goto(origin + '/editing')
	await expect(page.locator('main h1')).toHaveText('Editing')
	await expect(
		page.locator('a[href="https://reedsy.com/joshua-graber"]'),
	).toBeVisible()
	await choosePublicTheme(page, 'dark')
	await page.locator('nav details > summary').click()
	await page.getByRole('button', { name: 'Español' }).click()
	await expect(page.locator('main h1')).toHaveText('Edición')
	await expect(page.locator('main a[href="/contact"]')).toBeVisible()
	await page.locator('nav a[href="/software"]').click()
	await expect(page.locator('#projects-heading')).toHaveText(
		'Proyectos seleccionados',
	)
	await expect(page.locator('html')).toHaveClass(/\bdark\b/)
	await expect(
		page.locator('iframe[loading=lazy][referrerpolicy=no-referrer]'),
	).toHaveCount(3)
	await expect(page.locator('main a[href="https://my.aura.com"]')).toBeVisible()
	const header = page.locator('[data-site-header]')
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth),
	).toBeLessThanOrEqual(320)
	await page.evaluate(() => window.scrollTo(0, 350))
	await expect(header).toHaveClass(/-translate-y-full/)
	await page.evaluate(() => window.scrollTo(0, 200))
	await expect(header).not.toHaveClass(/-translate-y-full/)
	await page.locator('main a[href="/contact"]').click()
	await expect(page.locator('#verify-form')).toBeVisible()
	expect(scripts).toEqual([])
	const plain = await browser.newPage({
		javaScriptEnabled: false,
		locale: 'es-ES',
	})
	try {
		await plain.route('https://**', (route) => route.abort())
		for (const path of ['/editing', '/software']) {
			await plain.goto(origin + path)
			await expect(plain.locator('main a[href="/contact"]')).toBeVisible()
			await expect(plain.locator('script[src]')).toHaveCount(0)
		}
		await plain.goto(origin + '/experiments/mathews-algorithm')
		await expect(
			plain.getByRole('heading', { name: 'Instrucciones' }),
		).toBeVisible()
		await expect(
			plain.locator('a[href="/pdf/mathews_algorithm.pdf"]'),
		).toBeVisible()
		await expect(plain.locator('main noscript p')).toContainText(
			'Activa JavaScript',
		)
	} finally {
		await plain.close()
	}
})

test('Mathews restores edits and persists the generated table in both clients', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const url = origin + '/experiments/mathews-algorithm'
	const save = origin + '/resources/experiments/mathews-algorithm'
	const db = fixtureDb('production')
	const writes: string[] = []
	page.on('request', (r) => {
		if (r.url() === save && r.method() === 'POST') writes.push(r.postData()!)
	})
	await page.route('https://**', (route) => route.abort())
	try {
		await page.goto(url)
		const cell = page.getByLabel('Set 1, element 1', { exact: true })
		await expect(cell).toBeVisible()
		await expect(page.locator('.dipo-mathews__sets-list li')).toHaveCount(8)
		if (lightweight) {
			await expect(page.locator('script[src]')).toHaveCount(1)
			await expect(page.locator('script[src]')).toHaveAttribute(
				'src',
				/wheel-island-/,
			)
		}
		expect(writes).toEqual([])
		const saved = page.waitForResponse(save)
		await cell.fill('River')
		expect((await saved).ok()).toBe(true)
		await expect(
			page.locator('.dipo-mathews__sets-list').first(),
		).toContainText('River')
		const sessionId = new URLSearchParams(writes[0]).get('id')!
		const read = () =>
			db.userCreatedMathewsAlgorithm.findUniqueOrThrow({ where: { sessionId } })
		expect(JSON.parse((await read()).table)).toHaveProperty('0.0', 'River')
		await page.reload()
		await expect(cell).toHaveValue('River')
		expect(writes).toHaveLength(1)
		await page.route(
			save,
			(route) => route.fulfill({ status: 500, json: { ok: false } }),
			{ times: 1 },
		)
		const failure = page.waitForResponse(save)
		await cell.fill('Local only')
		expect((await failure).status()).toBe(500)
		await page.goto(url + '?wheel=router')
		await expect(cell).toHaveValue('Local only')
		expect(writes).toHaveLength(2)
		await expect(page.locator('nav button[aria-haspopup="menu"]')).toBeVisible()
		const recovered = page.waitForResponse(save)
		await page.getByLabel('Shift passes').fill('2')
		expect((await recovered).ok()).toBe(true)
		expect(await read()).toMatchObject({
			shiftPasses: 2,
			table: expect.stringContaining('Local only'),
		})
		await page.goto(url)
		await page.locator('nav summary').click()
		await page.getByRole('button', { name: 'Español' }).click()
		await expect(
			page.getByLabel('Conjunto 1, elemento 1', { exact: true }),
		).toHaveValue('Local only')
		await expect(
			page.getByRole('heading', { name: 'Taller del algoritmo de Mathews' }),
		).toBeVisible()
		expect(writes).toHaveLength(3)
	} finally {
		await db.$disconnect()
	}
})

test('Mathews saves a newer edit while an earlier request is stalled', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const save = origin + '/resources/experiments/mathews-algorithm'
	const db = fixtureDb('production')
	let resume!: () => void
	const delayed = new Promise<void>((resolve) => {
		resume = resolve
	})
	await page.route(
		save,
		async (route) => {
			await delayed
			await route.continue()
		},
		{ times: 1 },
	)
	try {
		await page.goto(origin + '/experiments/mathews-algorithm')
		const cell = page.getByLabel('Set 1, element 1', { exact: true })
		await expect(cell).toBeVisible()
		await page.clock.setFixedTime(new Date())
		const first = page.waitForRequest(save)
		await cell.fill('First')
		const request = await first
		const sessionId = new URLSearchParams(request.postData()!).get('id')!
		const second = page.waitForResponse(save, { timeout: 5000 })
		await cell.fill('Second')
		expect((await second).ok()).toBe(true)
		const stale = page.waitForResponse(save)
		resume()
		expect((await stale).ok()).toBe(true)
		const stored = await db.userCreatedMathewsAlgorithm.findUniqueOrThrow({
			where: { sessionId },
		})
		expect(JSON.parse(stored.table)).toHaveProperty('0.0', 'Second')
	} finally {
		resume()
		await db.$disconnect()
	}
})

test('Mathews coalesces typing and saves the last edit on navigation', async ({
	page,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const url = origin + '/experiments/mathews-algorithm'
	const save = origin + '/resources/experiments/mathews-algorithm'
	const db = fixtureDb('production')
	const writes: string[] = []
	page.on('request', (request) => {
		if (request.url() === save) writes.push(request.postData()!)
	})
	try {
		for (const query of ['', '?wheel=router']) {
			await page.goto(url + query)
			const cell = page.getByLabel('Set 1, element 1', { exact: true })
			const text = query ? 'Revised text' : 'First text'
			await cell.fill('')
			await cell.pressSequentially(text)
			const sessionId = await page.evaluate(
				() => localStorage.getItem('mathews-algorithm-session-id')!,
			)
			expect(writes).toHaveLength(0)
			await page.locator('nav a[href="/editing"]').click()
			await expect(page.locator('main h1')).toHaveText('Editing')
			await expect
				.poll(
					async () =>
						(
							await db.userCreatedMathewsAlgorithm.findUnique({
								where: { sessionId },
							})
						)?.table,
				)
				.toContain(text)
			expect(writes.splice(0)).toHaveLength(1)
		}
	} finally {
		await db.$disconnect()
	}
})

test('concurrent Mathews saves preserve the newest table, even with a fast client clock', async ({
	request,
}, testInfo) => {
	const origin = String(testInfo.config.metadata.productionURL)
	const sessionId = crypto.randomUUID()
	const fastClock = Date.now() + 6 * 60_000
	async function send(index: number, shiftPasses = '1') {
		const res = await request.post(
			origin + '/resources/experiments/mathews-algorithm',
			{
				form: {
					id: sessionId,
					size: '2',
					shiftPasses,
					table: JSON.stringify([
						[String(index), ''],
						['', ''],
					]),
					updatedAt: new Date(fastClock + index).toISOString(),
				},
			},
		)
		expect(res.status()).toBe(shiftPasses === '1' ? 200 : 400)
	}
	const db = fixtureDb('production')
	try {
		await send(12, '1e30')
		expect(
			await db.userCreatedMathewsAlgorithm.count({ where: { sessionId } }),
		).toBe(0)
		await Promise.all(Array.from({ length: 12 }, (_, index) => send(index)))
		await send(0)
		const stored = await db.userCreatedMathewsAlgorithm.findUniqueOrThrow({
			where: { sessionId },
		})
		expect(JSON.parse(stored.table)).toHaveProperty('0.0', '11')
		expect(stored.sessionUpdatedAt.getTime()).toBe(fastClock + 11)
	} finally {
		await db.$disconnect()
	}
})
