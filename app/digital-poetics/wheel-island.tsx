import { createRoot, hydrateRoot } from 'react-dom/client'
import { prepareBrowserCatalog } from '#app/i18n/index.ts'
import MathewsApp from './MathewsApp.tsx'
import WheelApp from './WheelApp.tsx'

const root = document.getElementById('wheel-poem-root')
if (root) {
	await prepareBrowserCatalog()
	hydrateRoot(root, <WheelApp />, {
		onRecoverableError(error) {
			console.error(error)
			window.reportWheelError?.(error, 'hydrate')
		},
	})
}

const mathewsRoot = document.getElementById('mathews-algorithm-root')
if (mathewsRoot) {
	await prepareBrowserCatalog()
	createRoot(mathewsRoot).render(<MathewsApp />)
}
