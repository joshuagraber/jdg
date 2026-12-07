import { expect, test } from '@playwright/test'

test('navigation reflows and responds to scroll direction', async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 700 })
	await page.goto('/writing')
	const header = page.locator('body > div > header').first()
	const nav = header.locator('nav')
	const brand = nav.getByRole('link').first()
	const writing = nav.getByRole('link', { name: 'writing' })
	const controls = nav.locator(':scope > div').last()
	const [brandBox, linksBox, controlsBox] = await Promise.all([
		brand.boundingBox(),
		writing.boundingBox(),
		controls.boundingBox(),
	])
	expect(brandBox).not.toBeNull()
	expect(linksBox).not.toBeNull()
	expect(controlsBox).not.toBeNull()
	expect(controlsBox!.y).toBeLessThan(linksBox!.y)
	expect(brandBox!.y).toBeLessThan(linksBox!.y)
	expect(controlsBox!.x + controlsBox!.width).toBeLessThanOrEqual(320)
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth),
	).toBeLessThanOrEqual(320)

	await writing.click()
	await page.evaluate(() => window.scrollTo(0, 500))
	await expect(header).toHaveClass(/-translate-y-full/)
	await expect
		.poll(() =>
			header.evaluate((element) => element.getBoundingClientRect().bottom),
		)
		.toBeLessThanOrEqual(1)
	await page.evaluate(() => window.scrollTo(0, 400))
	await expect(header).not.toHaveClass(/-translate-y-full/)
	await page.evaluate(async () => {
		window.dispatchEvent(new Event('scroll'))
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
		)
	})
	await expect(header).not.toHaveClass(/-translate-y-full/)
})
