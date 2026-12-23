import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { getFormat } from '@lingui/cli/api'
import { build } from 'esbuild'
import { type Plugin } from 'vite'

// Keep the isolated editor out of the shared React + Router chunk. Bundle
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

	const { outputFiles } = await build({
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
	const [script] = outputFiles
	if (!script || outputFiles.length !== 1)
		throw new Error('Expected one Wheel Poem script')
	const fileName = 'assets/' + basename(script.path)
	return {
		name: 'wheel-island',
		config: () => ({
			define: {
				'import.meta.env.WHEEL_ISLAND_URL': JSON.stringify('/' + fileName),
			},
		}),
		generateBundle() {
			if (this.environment.name === 'client')
				this.emitFile({ type: 'asset', fileName, source: script.contents })
		},
	}
}
