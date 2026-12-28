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
import { applyClientThemePreference } from '#app/utils/theme.client.ts'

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
