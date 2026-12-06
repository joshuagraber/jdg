import { z } from 'zod'
import { i18n } from '#app/i18n/index.ts'

export const USERNAME_MIN_LENGTH = 3
export const USERNAME_MAX_LENGTH = 20

export const UsernameSchema = z
	.string({
		error: (issue) =>
			issue.input === undefined ? i18n._('Username is required') : undefined,
	})
	.min(USERNAME_MIN_LENGTH, { error: () => i18n._('Username is too short') })
	.max(USERNAME_MAX_LENGTH, { error: () => i18n._('Username is too long') })
	.regex(/^[a-zA-Z0-9_]+$/, {
		error: () =>
			i18n._('Username can only include letters, numbers, and underscores'),
	})
	// users can type the username in any case, but we store it in lowercase
	.transform((value) => value.toLowerCase())

export const PasswordSchema = z
	.string({
		error: (issue) =>
			issue.input === undefined ? i18n._('Password is required') : undefined,
	})
	.min(6, { error: () => i18n._('Password is too short') })
	.max(100, { error: () => i18n._('Password is too long') })
export const NameSchema = z
	.string({
		error: (issue) =>
			issue.input === undefined ? i18n._('Name is required') : undefined,
	})
	.min(3, { error: () => i18n._('Name is too short') })
	.max(40, { error: () => i18n._('Name is too long') })
export const EmailSchema = z
	.string({
		error: (issue) =>
			issue.input === undefined ? i18n._('Email is required') : undefined,
	})
	.email({ error: () => i18n._('Email is invalid') })
	.min(3, { error: () => i18n._('Email is too short') })
	.max(100, { error: () => i18n._('Email is too long') })
	// users can type the email in any case, but we store it in lowercase
	.transform((value) => value.toLowerCase())

export const PasswordAndConfirmPasswordSchema = z
	.object({ password: PasswordSchema, confirmPassword: PasswordSchema })
	.superRefine(({ confirmPassword, password }, ctx) => {
		if (confirmPassword !== password) {
			ctx.addIssue({
				path: ['confirmPassword'],
				code: 'custom',
				message: i18n._('The passwords must match'),
			})
		}
	})

export const VerificationCodeSchema = z
	.string({
		error: (issue) =>
			issue.input === undefined
				? i18n._('Invalid input: expected string, received undefined')
				: undefined,
	})
	.min(6, {
		error: () => i18n._('Too small: expected string to have >=6 characters'),
	})
	.max(6, {
		error: () => i18n._('Too big: expected string to have <=6 characters'),
	})
