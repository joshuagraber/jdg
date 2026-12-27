// Both the hydrated and lightweight headers render the same language form.
export function watchLanguagePicker() {
	const picker = document.querySelector<HTMLDetailsElement>('#site-language')
	if (!picker) return
	return watchPicker(picker, picker.querySelector('summary')!, (open) => {
		picker.open = open
	})
}

export function watchPicker(
	picker: HTMLElement,
	trigger: HTMLElement,
	setOpen: (open: boolean) => void,
) {
	const controller = new AbortController()
	const { signal } = controller
	const close = () => setOpen(false)
	function dismissOutside(event: Event) {
		if (!event.composedPath().includes(picker)) close()
	}
	document.addEventListener('pointerdown', dismissOutside, {
		signal,
		capture: true,
	})
	document.addEventListener('focusin', dismissOutside, { signal })
	window.addEventListener('pagehide', close, { signal })
	picker.addEventListener(
		'keydown',
		(event) => {
			if (event.key === 'Escape') {
				close()
				trigger.focus({ preventScroll: true })
				return
			}
			if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
			event.preventDefault()
			const items = Array.from(picker.querySelectorAll('button')).filter(
				(item) => item !== trigger,
			)
			const current = items.findIndex((item) => item === document.activeElement)
			let next = 0
			if (event.key === 'End') next = items.length - 1
			if (event.key === 'ArrowDown') next = (current + 1) % items.length
			if (event.key === 'ArrowUp')
				next = current <= 0 ? items.length - 1 : current - 1
			setOpen(true)
			items[next]?.focus({ preventScroll: true })
		},
		{ signal },
	)
	return () => {
		controller.abort()
		close()
	}
}
