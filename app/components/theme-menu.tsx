import { type ComponentProps, type ReactElement, useRef } from 'react'
import { useFetcher } from 'react-router'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from '#app/components/ui/dropdown-menu.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { siteCopy } from '#app/content/site-copy.ts'
import {
	type action,
	type ThemePreference,
	themePreferences,
	themeIcons,
} from '#app/routes/resources+/theme-switch.tsx'

const THEME_COOKIE_NAME = 'en_theme'
const THEME_COOKIE_MAX_AGE = 31_536_000

function applyClientThemePreference(theme: ThemePreference) {
	if (typeof document === 'undefined') return

	if (theme === 'system') {
		document.cookie = `${THEME_COOKIE_NAME}=; Max-Age=-1; Path=/`

		const systemPrefersDark = window.matchMedia(
			'(prefers-color-scheme: dark)',
		).matches
		document.documentElement.classList.toggle('dark', systemPrefersDark)
		document.documentElement.classList.toggle('light', !systemPrefersDark)
		return
	}

	document.cookie = `${THEME_COOKIE_NAME}=${theme}; Max-Age=${THEME_COOKIE_MAX_AGE}; Path=/`
	document.documentElement.classList.toggle('dark', theme === 'dark')
	document.documentElement.classList.toggle('light', theme === 'light')
}

export function ThemeMenu({
	children,
	mode,
	align,
	side,
	keyboard,
}: {
	children: ReactElement
	mode: ThemePreference
	align: ComponentProps<typeof DropdownMenuContent>['align']
	side: ComponentProps<typeof DropdownMenuContent>['side']
	keyboard: boolean
}) {
	const fetcher = useFetcher<typeof action>()
	const firstItem = useRef<HTMLButtonElement>(null)
	// The first keydown preceded Radix mounting. Later opens are handled by Radix.
	const focusFirst = useRef(keyboard)
	return (
		<DropdownMenu modal={false} defaultOpen>
			<DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
			<DropdownMenuContent
				align={align}
				side={side}
				onFocus={() => {
					if (!focusFirst.current) return
					focusFirst.current = false
					firstItem.current?.focus({ preventScroll: true })
				}}
			>
				<fetcher.Form
					id="theme-switch"
					method="POST"
					action="/resources/theme-switch"
				>
					{themePreferences.map((preference) => (
						<DropdownMenuItem key={preference} asChild>
							<button
								ref={preference === 'system' ? firstItem : null}
								type="submit"
								name="theme"
								value={preference}
								onClick={() => applyClientThemePreference(preference)}
								className={`flex w-full items-center gap-2 ${
									mode === preference ? 'text-primary' : ''
								}`}
							>
								<Icon name={themeIcons[preference]} />
								{siteCopy.theme[preference]}
							</button>
						</DropdownMenuItem>
					))}
				</fetcher.Form>
			</DropdownMenuContent>
		</DropdownMenu>
	)
}
