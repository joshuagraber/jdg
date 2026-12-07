import { z } from 'zod'
import { i18n } from '#app/i18n/index.ts'

const optionalText = z.preprocess((value) => {
	if (typeof value !== 'string') return value
	return value.trim() === '' ? undefined : value
}, z.string().min(1).optional())

const optionalId = z.preprocess((value) => {
	if (typeof value !== 'string') return value
	const trimmed = value.trim()
	return trimmed === '' ? undefined : trimmed
}, z.string().min(1).optional())

export const PostSchemaCreate = z.object({
	title: z.string().min(1),
	description: z.string().min(1).optional(),
	content: z.string().min(1),
	slug: z.string().min(1).optional(),
	publishAt: z.date().optional().optional(),
	previewTitle: optionalText,
	previewDescription: optionalText,
	previewImageId: optionalId,
})

export const PostSchemaUpdate = z.object({
	title: z.string().min(1),
	description: z.string().min(1).optional(),
	content: z.string().min(1),
	slug: z.string().min(1),
	publishAt: z.date().optional(),
	previewTitle: optionalText,
	previewDescription: optionalText,
	previewImageId: optionalId,
})

export const postFormError: z.core.$ZodErrorMap = (issue) => {
	if (issue.code === 'invalid_type') {
		const received = Array.isArray(issue.input)
			? 'array'
			: issue.input === null
				? 'null'
				: typeof issue.input === 'object'
					? Object.prototype.toString.call(issue.input).slice(8, -1)
					: typeof issue.input
		return i18n._('Invalid input: expected {expected}, received {received}', {
			expected: issue.expected,
			received,
		})
	}
	if (issue.code === 'too_small' && issue.origin === 'string') {
		return i18n._('Too small: expected string to have >={minimum} characters', {
			minimum: issue.minimum,
		})
	}
}

/**
 * V2 keeps publication actions explicit. These values are intentionally
 * parsed at the route boundary instead of being inferred from a date field.
 */
export const PublicationIntentSchema = z.enum([
	'save-draft',
	'publish',
	'schedule',
	'unpublish',
	'cancel-schedule',
])

export const LocaleSchema = z
	.string()
	.trim()
	.regex(/^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*$/)
