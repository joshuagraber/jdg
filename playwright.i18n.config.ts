import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { parse } from 'dotenv'

const testDir = (process.env.I18N_TEST_DIR ??= mkdtempSync(
	join(tmpdir(), 'jdg-i18n-'),
))
const localPort = 3117
const productionPort = 3118
const config = parse(readFileSync('.env.example'))
const recipient = 'i18n-browser@example.test'

function server(mode: 'development' | 'production', port: number) {
	const dbPath = join(testDir, `${mode}.sqlite`)
	writeFileSync(dbPath, '', { flag: 'a' })
	return {
		command:
			'npx prisma migrate deploy && npx cross-env FRAGMENTS_PUBLICATION_V2=false node scripts/reconcile-fragments-publication-v2.ts --write-freeze && node index.js',
		url: `http://localhost:${port}`,
		timeout: 60_000,
		reuseExistingServer: false,
		env: {
			...config,
			AWS_ACCESS_KEY_ID: '',
			AWS_SECRET_ACCESS_KEY: '',
			AWS_REGION: 'us-east-1',
			NODE_ENV: mode,
			PORT: String(port),
			TZ: 'UTC',
			DATABASE_PATH: dbPath,
			DATABASE_URL: `file:${dbPath}`,
			CACHE_DATABASE_PATH: join(testDir, `${mode}-cache.sqlite`),
			FRAGMENTS_PUBLICATION_V2: 'true',
			JDG_CONTACT_SEND_TO: recipient,
			INTERNAL_COMMAND_TOKEN: '',
			MOCKS: 'true',
			PLAYWRIGHT_TEST_BASE_URL: `http://localhost:${port}`,
			VITE_CACHE_DIR: join(testDir, 'vite'),
			SENTRY_DSN: '',
		},
	}
}

export default defineConfig({
	testDir: './tests/e2e',
	testMatch: 'i18n.browser.ts',
	timeout: 45_000,
	globalTeardown: './tests/setup/i18n-browser-teardown.ts',
	reporter: 'list',
	use: {
		...devices['Desktop Chrome'],
		baseURL: `http://localhost:${localPort}`,
		timezoneId: 'UTC',
		colorScheme: 'light',
	},
	metadata: { productionURL: `http://localhost:${productionPort}`, recipient },
	webServer: [
		server('development', localPort),
		server('production', productionPort),
	],
})
