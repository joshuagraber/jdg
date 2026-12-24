import { createRoot, hydrateRoot } from 'react-dom/client'
import { prepareBrowserCatalog } from '#app/i18n/index.ts'
import MathewsApp from './MathewsApp.tsx'
import WheelApp from './WheelApp.tsx'

async function save(fields: Record<string, string>) {
	const response = await fetch('/resources/experiments/wheel-poem', {
		method: 'POST',
		body: new URLSearchParams(fields),
	})
	const result = response.ok ? await response.json() : null
	if (
		!result ||
		typeof result !== 'object' ||
		!('ok' in result) ||
		result.ok !== true
	) {
		throw new Error('Wheel poem persistence request failed')
	}
}

const root = document.getElementById('wheel-poem-root')
if (root) {
	await prepareBrowserCatalog()
	hydrateRoot(
		root,
		<WheelApp
			onSave={(fields) =>
				void save(fields).catch((error: unknown) => {
					console.error(error)
					window.reportWheelError?.(error, 'save')
				})
			}
		/>,
		{
			onRecoverableError(error) {
				console.error(error)
				window.reportWheelError?.(error, 'hydrate')
			},
		},
	)
}

const mathewsRoot = document.getElementById('mathews-algorithm-root')
if (mathewsRoot) {
	await prepareBrowserCatalog()
	createRoot(mathewsRoot).render(<MathewsApp />)
}
