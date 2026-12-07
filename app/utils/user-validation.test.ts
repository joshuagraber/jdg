import { describe, expect, test } from 'vitest'
import { UsernameSchema } from './user-validation.ts'

describe('username validation', () => {
	test('explains multiple invalid conditions without repeating messages', () => {
		const result = UsernameSchema.safeParse('!')
		expect(result.success).toBe(false)
		if (!result.success) {
			expect(result.error.issues.map((issue) => issue.message)).toEqual([
				'Use at least 3 characters.',
				'Use only letters, numbers, or underscores.',
			])
		}
	})

	test('enforces the upper length limit', () => {
		const result = UsernameSchema.safeParse('a'.repeat(21))
		expect(result.success).toBe(false)
		if (!result.success) {
			expect(result.error.issues[0]?.message).toBe(
				'Use no more than 20 characters.',
			)
		}
		expect(UsernameSchema.parse('A_1')).toBe('a_1')
	})
})
