import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page, type Response } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { parse } from 'dotenv'
import { createCookieSessionStorage } from 'react-router'
import { parseString } from 'set-cookie-parser'
import { i18n } from '#app/i18n/index.ts'
import { withPseudoUi } from '#app/i18n/request.server.ts'
import { requireEmail } from '#tests/mocks/utils.ts'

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
		for (const browserPage of [plainPage, page]) {
			await browserPage.route(/\/resources\/link-preview(?:\?|$)/, (route) =>
				route.fulfill({
					json: { url: 'https://example.test', title: 'Preview' },
				}),
			)
		}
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
		const requiredError = await withPseudoUi(() =>
			i18n._('Invalid input: expected string, received undefined'),
		)
		await expect(
			page.getByText(requiredError, { exact: true }).first(),
		).toBeVisible()
		await page.locator('input[name="name"]').fill('I18n QA <0>text</0>')
		await page.locator('input[name="email"]').fill('sender@example.test')
		await page
			.locator('textarea[name="message"]')
			.fill('Email body for the localization check.')
		await submit.click()
		await expect(page).toHaveURL('/')
		const toast = page.locator('[data-sonner-toast]')
		await expect(toast).toContainText(/[^\u0000-\u007f]/)
		await expect(toast).not.toContainText('Message sent')
		const dismiss = toast.getByRole('button', {
			name: await withPseudoUi(() => i18n._('Close toast')),
		})
		await dismiss.click()
		await expect(toast).toHaveCount(0)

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
	await page.route(/\/resources\/link-preview(?:\?|$)/, (route) =>
		route.fulfill({ json: { url: 'https://example.test', title: 'Preview' } }),
	)
	const production = await page.goto(`${productionURL}/writing`)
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

test('the English editor list keeps the browser time zone across a date boundary', async ({
	browser,
}, testInfo) => {
	const baseURL = String(testInfo.config.metadata.productionURL)
	const db = fixtureDb('production')
	const user = await createEditor(db, 'i18n-timezone-editor')
	try {
		await db.post.create({
			data: {
				authorId: user.id,
				title: 'Timezone boundary',
				slug: 'timezone-boundary',
				content: 'Fixture',
				createdAt: new Date('2026-12-06T00:15:00Z'),
			},
		})
		for (const [timezoneId, expected] of [
			['America/Los_Angeles', 'Created 05 Dec 2026'],
			['UTC', 'Created 06 Dec 2026'],
		] as const) {
			const context = await browser.newContext({ baseURL, timezoneId })
			try {
				await context.addCookies([
					await signedSession(user.sessions[0]!.id, baseURL),
					{
						name: 'CH-time-zone',
						value: encodeURIComponent(timezoneId),
						url: baseURL,
					},
				])
				const page = await context.newPage()
				const errors: string[] = []
				page.on('pageerror', (error) => errors.push(error.message))
				page.on('console', (message) => {
					if (message.type() === 'error' && /hydrat/i.test(message.text())) {
						errors.push(message.text())
					}
				})
				expect((await page.goto('/admin/fragments'))?.status()).toBe(200)
				await expect(page.getByText(expected, { exact: true })).toBeVisible()
				expect(errors).toEqual([])
			} finally {
				await context.close()
			}
		}
	} finally {
		await db.user.delete({ where: { id: user.id } })
		await db.$disconnect()
	}
})
