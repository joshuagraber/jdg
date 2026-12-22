import { parseWithZod } from '@conform-to/zod/v4'
import { invariantResponse } from '@epic-web/invariant'
import { type ComponentProps, useEffect, useState } from 'react'
import {
	data,
	type ActionFunctionArgs,
	redirect,
	useFetcher,
	useFetchers,
} from 'react-router'
import { z } from 'zod'
import { type ThemeMenu } from '#app/components/theme-menu.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { type DropdownMenuContent } from '#app/components/ui/dropdown-menu.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { siteCopy } from '#app/content/site-copy.ts'
import { useHints, useOptionalHints } from '#app/utils/client-hints.tsx'
import { cn } from '#app/utils/misc.tsx'
import {
	useOptionalRequestInfo,
	useRequestInfo,
} from '#app/utils/request-info.ts'
import { type Theme, setTheme } from '#app/utils/theme.server.ts'

export const themeIcons = {
	system: 'laptop',
	light: 'sun',
	dark: 'moon',
} as const
export const themePreferences = ['system', 'light', 'dark'] as const
export type ThemePreference = (typeof themePreferences)[number]

export async function action({ request }: ActionFunctionArgs) {
	const formData = await request.formData()
	const submission = parseWithZod(formData, {
		schema: z.object({
			theme: z.enum(themePreferences),
			redirectTo: z.string().optional(),
		}),
	})

	invariantResponse(submission.status === 'success', 'Invalid theme received')

	const { theme, redirectTo } = submission.value

	const responseInit = {
		headers: { 'set-cookie': setTheme(theme) },
	}
	if (redirectTo) {
		return redirect(redirectTo, responseInit)
	} else {
		return data({ result: submission.reply() }, responseInit)
	}
}

function loadThemeMenu() {
	return import('#app/components/theme-menu.tsx')
}

function preloadThemeMenu() {
	void loadThemeMenu().catch(() => {
		// Only switch to the fallback if the reader actually opens the menu.
	})
}

function focusThemeSelect(select: HTMLSelectElement | null) {
	select?.focus({ preventScroll: true })
}

// A failed module request can stay cached until the next document load.
function NativeThemeSwitch({ mode }: { mode: ThemePreference }) {
	const fetcher = useFetcher<typeof action>()
	return (
		<select
			aria-label={siteCopy.theme.change}
			className="h-8 rounded-md bg-background text-sm"
			ref={focusThemeSelect}
			value={mode}
			onChange={(event) => {
				void fetcher.submit(
					{ theme: event.currentTarget.value },
					{ method: 'POST', action: '/resources/theme-switch' },
				)
			}}
		>
			{themePreferences.map((preference) => (
				<option key={preference} value={preference}>
					{siteCopy.theme[preference]}
				</option>
			))}
		</select>
	)
}

export function ThemeSwitch({
	align = 'start',
	side = 'top',
	triggerClassName,
	userPreference,
}: {
	align?: ComponentProps<typeof DropdownMenuContent>['align']
	side?: ComponentProps<typeof DropdownMenuContent>['side']
	triggerClassName?: string
	userPreference?: Theme | null
}) {
	const [Menu, setMenu] = useState<typeof ThemeMenu | null>()
	const [opening, setOpening] = useState<'keyboard' | 'pointer' | null>(null)
	useEffect(() => {
		if (!opening || Menu !== undefined) return
		let cancelled = false
		void loadThemeMenu().then(
			({ ThemeMenu }) => {
				if (!cancelled) setMenu(() => ThemeMenu)
			},
			(error: unknown) => {
				if (cancelled) return
				setMenu(null)
				console.error('Could not load theme menu', error)
			},
		)
		return () => {
			cancelled = true
		}
	}, [opening, Menu])

	const optimisticMode = useOptimisticThemeMode()
	const mode = optimisticMode ?? userPreference ?? 'system'

	// Add system theme change listener
	useEffect(() => {
		if (mode === 'system') {
			const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')

			const handleChange = (e: MediaQueryListEvent) => {
				document.documentElement.classList.toggle('dark', e.matches)
				document.documentElement.classList.toggle('light', !e.matches)
			}

			mediaQuery.addEventListener('change', handleChange)

			// Set initial theme
			handleChange({ matches: mediaQuery.matches } as MediaQueryListEvent)

			return () => mediaQuery.removeEventListener('change', handleChange)
		}
	}, [mode])

	if (Menu === null) return <NativeThemeSwitch mode={mode} />
	const trigger = (
		<Button
			type="button"
			variant="ghost"
			size="icon"
			// The hidden label alone would otherwise load the medium-weight font.
			className={cn(
				'h-8 w-8 text-base font-normal text-foreground',
				triggerClassName,
			)}
			aria-label={siteCopy.theme.change}
			{...(!Menu && {
				'aria-haspopup': 'menu',
				'aria-expanded': false,
				'aria-busy': Boolean(opening),
				onPointerEnter: preloadThemeMenu,
				onFocus: preloadThemeMenu,
				onBlur: () => setOpening(null),
				onClick(event) {
					event.currentTarget.focus({ preventScroll: true })
					setOpening(
						opening ? null : event.detail === 0 ? 'keyboard' : 'pointer',
					)
				},
				onKeyDown(event) {
					if (event.key === 'Escape') setOpening(null)
					if (['Enter', ' ', 'ArrowDown'].includes(event.key)) {
						event.preventDefault()
						setOpening('keyboard')
					}
				},
			})}
		>
			<Icon name={themeIcons[mode]}>
				<span className="sr-only">{siteCopy.theme[mode]}</span>
			</Icon>
		</Button>
	)
	if (!Menu) return trigger
	return (
		<Menu
			align={align}
			side={side}
			mode={mode}
			keyboard={opening === 'keyboard'}
		>
			{trigger}
		</Menu>
	)
}

/**
 * If the user's changing their theme mode preference, this will return the
 * value it's being changed to.
 */
export function useOptimisticThemeMode() {
	const fetchers = useFetchers()
	const themeFetcher = fetchers.find(
		(f) => f.formAction === '/resources/theme-switch',
	)

	const theme = themeFetcher?.formData?.get('theme')
	return themePreferences.find((preference) => preference === theme)
}

/**
 * @returns the user's theme preference, or the client hint theme if the user
 * has not set a preference.
 */
export function useTheme() {
	const hints = useHints()
	const requestInfo = useRequestInfo()
	const optimisticMode = useOptimisticThemeMode()
	if (optimisticMode) {
		return optimisticMode === 'system' ? hints.theme : optimisticMode
	}
	return requestInfo.userPrefs.theme ?? hints.theme
}

export function useOptionalTheme() {
	const optionalHints = useOptionalHints()
	const optionalRequestInfo = useOptionalRequestInfo()
	const optimisticMode = useOptimisticThemeMode()
	if (optimisticMode) {
		return optimisticMode === 'system' ? optionalHints?.theme : optimisticMode
	}
	return optionalRequestInfo?.userPrefs.theme ?? optionalHints?.theme
}
