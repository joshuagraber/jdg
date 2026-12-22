import { useEffect } from 'react'
import { toast as showToast } from 'sonner'
import { Toaster } from '#app/components/ui/sonner.tsx'
import { i18n } from '#app/i18n/index.ts'
import { useTheme } from '#app/routes/resources+/theme-switch.tsx'
import { type Toast } from '#app/utils/toast.server.ts'

export function Notifications({
	pending,
	onShown,
}: {
	pending: Toast[]
	onShown: (shown: Toast[]) => void
}) {
	const theme = useTheme()
	useEffect(() => {
		if (!pending.length) return
		const timer = setTimeout(() => {
			for (const toast of pending) {
				showToast[toast.type](toast.title, {
					id: toast.id,
					description: toast.description,
				})
			}
			onShown(pending)
		}, 0)
		return () => clearTimeout(timer)
	}, [pending, onShown])
	return (
		<Toaster
			closeButton
			position="top-center"
			theme={theme}
			containerAriaLabel={i18n._('Notifications')}
		/>
	)
}
