import { unlink } from 'node:fs/promises'
import mdx from '@mdx-js/rollup'
import { reactRouter } from '@react-router/dev/vite'
import { sentryVitePlugin } from '@sentry/bundler-plugins/vite'
import { glob } from 'glob'
import remarkFrontmatter from 'remark-frontmatter'
import remarkMdxFrontmatter from 'remark-mdx-frontmatter'
import { envOnlyMacros } from 'vite-env-only'
import { defineConfig } from 'vitest/config'

const MODE = process.env.NODE_ENV

if (
	MODE === 'production' &&
	process.env.SENTRY_AUTH_TOKEN &&
	!process.env.COMMIT_SHA
) {
	throw new Error('COMMIT_SHA is required for Sentry release commits')
}

// Bundle the dependencies every page needs together so dozens of module
// preloads don't queue ahead of images. Leave route code split by default.
const clientGroups = [
	{
		name: 'framework',
		test: /[\\/]node_modules[\\/](react|react-dom|react-router)[\\/]/,
	},
	{ name: 'shell', test: /[\\/]app[\\/]root\.tsx$/ },
	{ name: 'validation', test: /[\\/]node_modules[\\/](@conform-to|zod)[\\/]/ },
	// Keep the small dependencies of cards and dates out of the request queue.
	{
		name: 'previews',
		test: /[\\/]app[\\/]components[\\/]publication-link\.tsx$/,
	},
	{ name: 'time', test: /[\\/]app[\\/]components[\\/]time\.tsx$/ },
]

export default defineConfig({
	environments: {
		client: {
			define: MODE === 'production' ? { __SENTRY_DEBUG__: false } : {},
			build: {
				...(MODE === 'production' && !process.env.SENTRY_AUTH_TOKEN
					? { sourcemap: false }
					: {}),
				rolldownOptions: {
					output: { codeSplitting: { groups: clientGroups } },
				},
			},
		},
	},
	build: {
		cssMinify: MODE === 'production',

		rollupOptions: {
			external: [/node:.*/, 'fsevents', '@prisma/client'],
		},

		assetsInlineLimit: (source: string) => {
			if (
				source.endsWith('sprite.svg') ||
				source.endsWith('favicon.svg') ||
				source.endsWith('apple-touch-icon.png')
			) {
				return false
			}
		},

		// Generate sourcemaps for development; use hidden maps in production
		// so the sourceMappingURL comment is omitted from built files.
		sourcemap:
			MODE === 'production' ? 'hidden' : MODE === 'test' ? false : true,
	},
	server: {
		watch: {
			ignored: ['**/playwright-report/**'],
		},
	},
	resolve: {
		tsconfigPaths: true,
	},
	plugins: [
		MODE === 'production' && process.env.WHEEL_ISLAND !== '0'
			? (await import('./other/wheel-island.ts')).wheelIsland()
			: null,
		MODE === 'production' && {
			name: 'remove-public-source-maps',
			async closeBundle() {
				if (this.environment.name !== 'client') return
				const maps = await glob('build/client/**/*.map')
				await Promise.all(maps.map((file) => unlink(file)))
			},
		},
		mdx({
			remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter],
		}),
		envOnlyMacros(),
		// it would be really nice to have this enabled in tests, but we'll have to
		// wait until https://github.com/remix-run/remix/issues/9871 is fixed
		process.env.NODE_ENV === 'test' ? null : reactRouter(),
		process.env.SENTRY_AUTH_TOKEN
			? sentryVitePlugin({
					disable: MODE !== 'production',
					errorHandler(error) {
						throw error
					},
					authToken: process.env.SENTRY_AUTH_TOKEN,
					org: process.env.SENTRY_ORG,
					project: process.env.SENTRY_PROJECT,
					release: {
						name:
							process.env.RELEASE_VERSION ??
							process.env.COMMIT_SHA ??
							'MISSING_RELEASE',
						dist: process.env.COMMIT_SHA,
						setCommits: false,
					},
					// The standalone script is an asset. Sentry's chunk-only staging
					// would discard its map before the upload with delete: true.
					sourcemaps: { delete: false },
				})
			: null,
	],
	// Avoid a dev server reload the first time a deferred control opens.
	optimizeDeps: { include: ['@radix-ui/react-dropdown-menu', 'sonner'] },
	test: {
		include: ['./app/**/*.test.{ts,tsx}'],
		setupFiles: ['./tests/setup/setup-test-env.ts'],
		globalSetup: ['./tests/setup/global-setup.ts'],
		restoreMocks: true,
		coverage: {
			include: ['app/**/*.{ts,tsx}'],
		},
	},
})
