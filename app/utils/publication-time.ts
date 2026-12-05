function scheduleFormatter(timeZone: string) {
	return new Intl.DateTimeFormat('en-GB', {
		timeZone,
		calendar: 'iso8601',
		numberingSystem: 'latn',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23',
	})
}

function localTimestamp(date: Date, formatter: Intl.DateTimeFormat) {
	const { year, month, day, hour, minute, second } = Object.fromEntries(
		formatter.formatToParts(date).map(({ type, value }) => [type, value]),
	)
	return `${year?.padStart(4, '0')}-${month}-${day}T${hour}:${minute}:${second}`
}

export function formatScheduleTime(date: Date, timeZone: string) {
	return localTimestamp(date, scheduleFormatter(timeZone)).slice(0, 16)
}

/** Find every instant that round-trips to the selected local minute. */
export function getScheduleInstants(value: string, timeZone: string) {
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return []
	const local = `${value}:00`
	const wallTime = Date.parse(`${local}Z`)
	if (!Number.isFinite(wallTime)) return []

	let formatter: Intl.DateTimeFormat
	try {
		formatter = scheduleFormatter(timeZone)
	} catch (error) {
		if (error instanceof RangeError) return []
		throw error
	}

	const day = 24 * 60 * 60 * 1000
	const offsets = new Set(
		// Sample both sides of a potential offset transition.
		[wallTime - day, wallTime + day].map(
			(instant) =>
				Date.parse(`${localTimestamp(new Date(instant), formatter)}Z`) -
				instant,
		),
	)
	return [...offsets]
		.map((offset) => new Date(wallTime - offset))
		.filter((instant) => localTimestamp(instant, formatter) === local)
}
