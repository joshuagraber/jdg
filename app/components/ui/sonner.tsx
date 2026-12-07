import { Toaster as Sonner } from 'sonner'
import { i18n } from '#app/i18n/index.ts'

type ToasterProps = React.ComponentProps<typeof Sonner>
// TODO: re-style this
const Toaster = ({ theme, ...props }: ToasterProps) => {
	return (
		<Sonner
			theme={theme}
			className="toaster group"
			toastOptions={{
				closeButtonAriaLabel: i18n._('Close toast'),
				classNames: {
					toast:
						'group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg [&>[data-close-button="true"]]:text-primary [&>[data-close-button="true"]]:dark:text-primary-foreground',
					description: 'group-[.toast]:text-muted-foreground',
					actionButton:
						'group-[.toast]:bg-primary group-[.toast]:text-primary-foreground',
					cancelButton:
						'group-[.toast]:bg-muted group-[.toast]:text-muted-foreground',
				},
			}}
			{...props}
		/>
	)
}

export { Toaster }
