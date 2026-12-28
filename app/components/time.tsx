import { ClientOnly } from 'remix-utils/client-only'
import { getUiFormatLocale } from '#app/i18n/index.ts'

type TimeFormat = 'date' | 'dateTime'

interface TimeProps
	extends Omit<React.TimeHTMLAttributes<HTMLTimeElement>, 'dateTime'> {
	time: string | Date
	formatStyle?: TimeFormat
	locale?: string
	standalone?: boolean
}

function getDateTimeValue(time: string | Date) {
	return time instanceof Date ? time.toISOString() : time
}

function formatTime(date: Date, formatStyle: TimeFormat, locale?: string) {
	if (formatStyle === 'dateTime') {
		return new Intl.DateTimeFormat(locale ?? getUiFormatLocale(), {
			dateStyle: 'medium',
			timeStyle: 'short',
		}).format(date)
	}

	// Keep the site's day-first English dates, including on the default UI.
	return new Intl.DateTimeFormat(longDateLocale(locale), {
		dateStyle: 'long',
	}).format(date)
}

function longDateLocale(locale?: string) {
	return locale === 'en' || (!locale && getUiFormatLocale() === 'en-US')
		? 'en-GB'
		: (locale ?? getUiFormatLocale())
}

export function Time({
	time,
	formatStyle = 'date',
	locale,
	standalone,
	...props
}: TimeProps) {
	const dateTime = getDateTimeValue(time)
	if (standalone && formatStyle === 'date') {
		const language = longDateLocale(locale)
		const date = new Date(dateTime)
		return (
			<time dateTime={dateTime} data-date-locale={language} {...props}>
				{Number.isNaN(date.getTime())
					? dateTime
					: new Intl.DateTimeFormat(language, {
							dateStyle: 'long',
							timeZone: 'UTC',
						}).format(date)}
			</time>
		)
	}

	return (
		<ClientOnly
			fallback={
				<time dateTime={dateTime} {...props}>
					{null}
				</time>
			}
		>
			{() => {
				const date = new Date(dateTime)
				const formattedDate = Number.isNaN(date.getTime())
					? dateTime
					: formatTime(date, formatStyle, locale)

				return (
					<time dateTime={dateTime} {...props}>
						{formattedDate}
					</time>
				)
			}}
		</ClientOnly>
	)
}
