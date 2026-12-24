import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { getFormat } from '@lingui/cli/api'
import { getDebugIdSnippet, stringToUUID } from '@sentry/bundler-plugins/core'
import { build } from 'esbuild'
import { type Plugin } from 'vite'

// Keep both editors out of the shared React + Router chunk. Bundle
// both languages together so switching locale needs no extra round trip.
export async function wheelIsland(): Promise<Plugin> {
	const format = await getFormat(undefined, 'en')
	const catalog = await format.read('app/i18n/locales/en.po', 'en')
	const ids = Object.entries(catalog ?? {})
		.filter(([, message]) =>
			message.origin?.some(([path]) => path.startsWith('app/digital-poetics/')),
		)
		.map(([id]) => id)
	if (!ids.length) throw new Error('No digital poetics translations found')

	// This asset bypasses Vite's renderChunk. Reserve a line for Sentry so
	// esbuild maps the final script, including failures during startup.
	const upload = Boolean(process.env.SENTRY_AUTH_TOKEN)
	const placeholder = 'STANDALONE_EDITOR_DEBUG_ID'
	const { outputFiles } = await build({
		sourcemap: upload ? 'external' : false,
		banner: upload ? { js: getDebugIdSnippet(placeholder).code() } : undefined,
		entryPoints: ['app/digital-poetics/wheel-island.tsx'],
		bundle: true,
		minify: true,
		format: 'esm',
		target: 'es2022',
		define: {
			'import.meta.env.DEV': 'false',
			'process.env.NODE_ENV': '"production"',
		},
		write: false,
		outdir: 'assets',
		entryNames: 'wheel-island-[hash]',
		plugins: [
			{
				name: 'wheel-catalogs',
				setup(builder) {
					builder.onLoad(
						{ filter: /\/app\/i18n\/locales\/(en|es|pseudo)\.ts$/ },
						async ({ path }) => {
							if (basename(path) === 'pseudo.ts')
								return { contents: 'export const messages = {}' }
							const { messages } = await import(pathToFileURL(path).href)
							const subset = Object.fromEntries(
								ids.map((id) => {
									if (!messages[id])
										throw new Error('Missing wheel translation: ' + id)
									return [id, messages[id]]
								}),
							)
							return {
								contents: 'export const messages = ' + JSON.stringify(subset),
							}
						},
					)
				},
			},
		],
	})
	const script = outputFiles.find((file) => file.path.endsWith('.js'))
	const map = outputFiles.find((file) => file.path.endsWith('.js.map'))
	if (!script || (upload && !map))
		throw new Error('Missing standalone editor build output')
	const source = map
		? script.text.replaceAll(placeholder, stringToUUID(script.text))
		: script.contents
	// Keep the original Wheel-only build available for comparisons.
	const monitored = process.env.WHEEL_ISLAND !== '1'
	async function bundle(entry: string, format: 'iife' | 'esm') {
		const {
			outputFiles: [file],
		} = await build({
			entryPoints: ['app/digital-poetics/' + entry + '.ts'],
			bundle: true,
			minify: true,
			format,
			target: 'es2022',
			write: false,
			outdir: 'assets',
			entryNames: '[name]-[hash]',
			define: {
				'process.env.NODE_ENV': '"production"',
				__SENTRY_DEBUG__: 'false',
				__SENTRY_TRACING__: 'false',
			},
		})
		if (!file) throw new Error('Missing ' + entry)
		return file
	}
	const shell = await bundle('wheel-shell', 'iife')
	const monitor = monitored ? await bundle('wheel-monitor', 'iife') : null
	const errors = monitored ? await bundle('wheel-errors', 'esm') : null
	const fileName = 'assets/' + basename(script.path)
	return {
		name: 'wheel-island',
		config: () => ({
			define: {
				'import.meta.env.WHEEL_SHELL': JSON.stringify(shell.text),
				'import.meta.env.WHEEL_MONITOR': JSON.stringify(monitor?.text ?? ''),
				'import.meta.env.WHEEL_ERRORS_URL': JSON.stringify(
					errors ? '/assets/' + basename(errors.path) : '',
				),
				'import.meta.env.WHEEL_ISLAND_URL': JSON.stringify('/' + fileName),
			},
		}),
		generateBundle() {
			if (this.environment.name !== 'client') return
			if (errors)
				this.emitFile({
					type: 'asset',
					fileName: 'assets/' + basename(errors.path),
					source: errors.contents,
				})
			this.emitFile({ type: 'asset', fileName, source })
			if (map)
				this.emitFile({
					type: 'asset',
					fileName: fileName + '.map',
					source: map.contents,
				})
		},
	}
}
