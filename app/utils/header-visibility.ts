export function watchHeaderVisibility(setVisible: (visible: boolean) => void) {
	let lastY = window.scrollY
	let frame: number | undefined
	function handleScroll() {
		if (frame !== undefined) return
		frame = window.requestAnimationFrame(() => {
			frame = undefined
			const y = Math.max(0, window.scrollY)
			if (y <= window.innerHeight * 0.1 || y < lastY) setVisible(true)
			else if (y > lastY) setVisible(false)
			lastY = y
		})
	}
	window.addEventListener('scroll', handleScroll, { passive: true })
	return () => {
		window.removeEventListener('scroll', handleScroll)
		if (frame !== undefined) window.cancelAnimationFrame(frame)
	}
}
