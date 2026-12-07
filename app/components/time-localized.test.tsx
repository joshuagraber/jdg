// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Time } from './time.tsx'

test.each([
	['en', '16 August 2026'],
	['fr', '16 août 2026'],
	['ar-EG', '١٦ أغسطس ٢٠٢٦'],
])(
	'uses the document locale %s when displaying a date',
	(locale, formatted) => {
		const time = new Date(2026, 7, 16, 12)
		const { container } = render(<Time time={time} locale={locale} />)
		const element = container.querySelector('time')

		expect(element?.dateTime).toBe(time.toISOString())
		expect(element?.textContent).toBe(formatted)
	},
)
