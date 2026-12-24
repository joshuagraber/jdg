import { invariantResponse } from '@epic-web/invariant'
import { createId } from '@paralleldrive/cuid2'
import { data, type ActionFunctionArgs } from 'react-router'
import { z } from 'zod'
import { prisma } from '#app/utils/db.server.ts'

const MathewsAlgorithmSessionSchema = z.object({
	id: z.string().min(1),
	size: z.string().transform((value, ctx) => {
		const size = Number(value)
		if (!Number.isInteger(size) || size < 2 || size > 10) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: 'Invalid table size',
			})
			return z.NEVER
		}
		return size
	}),
	table: z
		.string()
		.transform((value, ctx) => {
			try {
				const parsed = JSON.parse(value)
				if (!Array.isArray(parsed)) {
					throw new Error('Table must be an array')
				}
				return parsed
			} catch {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					message: 'Invalid table payload',
				})
				return z.NEVER
			}
		})
		.pipe(z.array(z.array(z.string()))),
	shiftPasses: z.string().transform((value, ctx) => {
		const shiftPasses = Number(value)
		if (
			!Number.isInteger(shiftPasses) ||
			shiftPasses < 1 ||
			shiftPasses > 2_147_483_647
		) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: 'Invalid shift passes',
			})
			return z.NEVER
		}
		return shiftPasses
	}),
	updatedAt: z.string().transform((value, ctx) => {
		const timestamp = Date.parse(value)
		if (Number.isNaN(timestamp)) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: 'Invalid updatedAt timestamp',
			})
			return z.NEVER
		}
		return new Date(timestamp)
	}),
})

export async function action({ request }: ActionFunctionArgs) {
	invariantResponse(request.method === 'POST', 'Method not allowed', {
		status: 405,
		headers: { Allow: 'POST' },
	})

	const formData = await request.formData()
	const submission = MathewsAlgorithmSessionSchema.safeParse(
		Object.fromEntries(formData),
	)

	if (!submission.success) {
		console.error(
			'Invalid Mathews algorithm submission',
			submission.error.flatten(),
		)
		return data(
			{ ok: false, error: 'Invalid Mathews algorithm submission' },
			{ status: 400 },
		)
	}

	const { id, size, table, shiftPasses, updatedAt } = submission.data
	// Prisma stores SQLite DateTime values as integer milliseconds.
	const now = Date.now()

	try {
		await prisma.$executeRaw`
			INSERT INTO "UserCreatedMathewsAlgorithm"
				("id", "sessionId", "size", "table", "shiftPasses", "sessionUpdatedAt", "createdAt", "updatedAt")
			VALUES
				(${createId()}, ${id}, ${size}, ${JSON.stringify(table)}, ${shiftPasses}, ${BigInt(updatedAt.getTime())}, ${BigInt(now)}, ${BigInt(now)})
			ON CONFLICT ("sessionId") DO UPDATE SET
				"size" = excluded."size",
				"table" = excluded."table",
				"shiftPasses" = excluded."shiftPasses",
				"sessionUpdatedAt" = excluded."sessionUpdatedAt",
				"updatedAt" = excluded."updatedAt"
			WHERE "UserCreatedMathewsAlgorithm"."sessionUpdatedAt" < excluded."sessionUpdatedAt"
		`
	} catch (error) {
		console.error('Failed to persist Mathews algorithm session', error)
		return data({ ok: false, error: 'Unable to save session' }, { status: 500 })
	}

	return data({ ok: true })
}
