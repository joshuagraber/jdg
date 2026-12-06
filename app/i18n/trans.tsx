import { TransNoContext, type TransProps } from '@lingui/react/server'
import { getUiCatalog } from './index.ts'

export function Trans({ values, ...props }: TransProps) {
	// Treat values containing markup delimiters as React text, so they can't
	// be mistaken for component tags declared by the message.
	const safeValues =
		values &&
		Object.fromEntries(
			Object.entries(values).map(([name, value]) => [
				name,
				typeof value === 'string' && /[<>]/.test(value) ? <>{value}</> : value,
			]),
		)
	return (
		<TransNoContext
			{...props}
			values={safeValues}
			lingui={{ i18n: getUiCatalog() }}
		/>
	)
}
