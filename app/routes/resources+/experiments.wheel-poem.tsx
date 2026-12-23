import { invariantResponse } from '@epic-web/invariant'
import { data, type ActionFunctionArgs } from 'react-router'
import { z } from 'zod'
import { prisma } from '#app/utils/db.server.ts'

const WheelPoemSessionSchema = z.object({
	id: z.string().min(1),
	text: z.string().min(1),
	rotations: z
		.string()
		.transform((value, ctx) => {
			try {
				const parsed = JSON.parse(value)
				if (!Array.isArray(parsed)) {
					throw new Error('Rotations must be an array')
				}
				return parsed
			} catch {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					message: 'Invalid rotations payload',
				})
				return z.NEVER
			}
		})
		.pipe(z.array(z.number())),
	wheelSize: z
		.string()
		.optional()
		.transform((value) => {
			if (!value) return null
			const numericValue = Number(value)
			return Number.isFinite(numericValue) ? numericValue : null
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
	const submission = WheelPoemSessionSchema.safeParse(
		Object.fromEntries(formData),
	)

	if (!submission.success) {
		console.error('Invalid wheel poem submission', submission.error.flatten())
		return data(
			{ ok: false, error: 'Invalid wheel poem submission' },
			{ status: 400 },
		)
	}

	const { id, text, rotations, wheelSize, updatedAt } = submission.data
	// Rapid turns can arrive before the initial save. Compare and write in
	// one transaction, and don't let a future client clock lock out later edits.
	const now = new Date()
	const latest = new Date(now.getTime() + 5 * 60_000) // allow modest clock skew
	const values = {
		text,
		rotations: JSON.stringify(rotations),
		wheelSize,
		sessionUpdatedAt: updatedAt > latest ? now : updatedAt,
	}

	try {
		await prisma.$transaction(async (tx) => {
			const where = { sessionId: id }
			const existing = await tx.userCreatedWheelPoem.findUnique({
				where,
				select: { sessionUpdatedAt: true },
			})
			if (!existing) {
				await tx.userCreatedWheelPoem.create({ data: { ...where, ...values } })
			} else if (
				existing.sessionUpdatedAt < values.sessionUpdatedAt ||
				existing.sessionUpdatedAt > latest
			) {
				await tx.userCreatedWheelPoem.update({ where, data: values })
			}
		})
	} catch (error) {
		console.error('Failed to persist wheel poem session', error)
		return data({ ok: false, error: 'Unable to save session' }, { status: 500 })
	}

	return data({ ok: true })
}
