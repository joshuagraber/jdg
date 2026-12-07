import { defineConfig } from '@lingui/cli'

export default defineConfig({
	sourceLocale: 'en',
	locales: ['en', 'es', 'pseudo'],
	pseudoLocale: {
		locale: 'pseudo',
		prepend: '⟦',
		append: '⟧',
		extend: 0.35,
		extendCharacter: '· ',
	},
	fallbackLocales: { pseudo: 'en' },
	compileNamespace: 'ts',
	catalogs: [
		{
			path: '<rootDir>/app/i18n/locales/{locale}',
			include: ['<rootDir>/app', '<rootDir>/server'],
			exclude: ['**/*.test.*', '**/*.tst_unused.*', '**/i18n/locales/**'],
		},
	],
	runtimeConfigModule: { Trans: ['#app/i18n/trans.tsx', 'Trans'] },
})
