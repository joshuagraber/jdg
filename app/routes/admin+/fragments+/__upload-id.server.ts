import { createHash } from 'node:crypto'
import { i18n } from '#app/i18n/index.ts'

export function uploadId(request: Request, userId: string, kind: string) {
	const key = request.headers.get('Idempotency-Key')
	if (!key) return undefined
	if (
		!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
			key,
		)
	) {
		throw new Response(i18n._('Invalid upload key'), { status: 400 })
	}
	return `upload_${createHash('sha256').update(`${kind}:${userId}:${key}`).digest('hex')}`
}
