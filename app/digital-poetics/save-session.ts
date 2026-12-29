let keepaliveBytes = 0

export async function saveSession(
	experiment: 'wheel-poem' | 'mathews-algorithm',
	payload: URLSearchParams,
) {
	// URLSearchParams encodes to ASCII. Keepalive bodies share a 64 KiB budget.
	const bytes = payload.toString().length
	const keepalive = keepaliveBytes + bytes <= 64 * 1024
	if (keepalive) keepaliveBytes += bytes

	try {
		const response = await fetch(`/resources/experiments/${experiment}`, {
			method: 'POST',
			body: payload,
			keepalive,
		})
		const result: unknown = response.ok ? await response.json() : null
		if (
			!result ||
			typeof result !== 'object' ||
			!('ok' in result) ||
			result.ok !== true
		) {
			throw new Error(
				experiment === 'wheel-poem'
					? 'Wheel poem persistence request failed'
					: 'Mathews algorithm persistence request failed',
			)
		}
	} catch (error) {
		console.error(error)
		window.reportWheelError?.(error, 'save')
	} finally {
		if (keepalive) keepaliveBytes -= bytes
	}
}
