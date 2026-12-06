import { parseWithZod } from '@conform-to/zod/v4'
import { evaluate } from '@mdx-js/mdx'
import * as jsxRuntime from 'react/jsx-runtime'
import remarkFrontmatter from 'remark-frontmatter'
import remarkMdxFrontmatter from 'remark-mdx-frontmatter'
import { expect, test, vi } from 'vitest'
import { z } from 'zod'
import { checkHoneypot, honeypot } from './honeypot.server.ts'
import {
	PasswordAndConfirmPasswordSchema,
	UsernameSchema,
} from './user-validation.ts'

test('form validation preserves required messages and normalized values', () => {
	const schema = z
		.object({ username: UsernameSchema })
		.and(PasswordAndConfirmPasswordSchema)
	const empty = parseWithZod(new FormData(), { schema })
	expect(empty.status).toBe('error')
	expect(empty.reply().error?.username).toContain('Username is required')
	const data = new FormData()
	data.set('username', 'Example_User')
	data.set('password', 'password123')
	data.set('confirmPassword', 'password123')
	const valid = parseWithZod(data, { schema })
	expect(valid.status).toBe('success')
	if (valid.status === 'success')
		expect(valid.value.username).toBe('example_user')
	data.set('confirmPassword', 'different')
	expect(
		parseWithZod(data, { schema }).reply().error?.confirmPassword,
	).toContain('The passwords must match')
})

test('honeypot rejects filled fields and accepts empty fields', async () => {
	const props = await honeypot.getInputProps()
	const form = new FormData()
	form.set(props.nameFieldName, '')
	if (props.validFromFieldName)
		form.set(props.validFromFieldName, props.encryptedValidFrom)
	await expect(checkHoneypot(form)).resolves.toBeUndefined()
	form.set(props.nameFieldName, 'spam')
	await expect(checkHoneypot(form)).rejects.toMatchObject({ status: 400 })
})

test('honeypot rejects malformed encrypted timestamps in production', async () => {
	vi.stubEnv('NODE_ENV', 'production')
	vi.resetModules()
	try {
		const { honeypot: productionHoneypot, checkHoneypot: check } = await import(
			'./honeypot.server.ts'
		)
		const props = await productionHoneypot.getInputProps()
		const form = new FormData()
		form.set(props.nameFieldName, '')
		form.set(props.validFromFieldName!, props.encryptedValidFrom)
		await expect(check(form)).resolves.toBeUndefined()
		form.set(props.validFromFieldName!, 'invalid!')
		await expect(check(form)).rejects.toMatchObject({ status: 400 })
		form.set(props.validFromFieldName!, 'garbage')
		await expect(check(form)).rejects.toMatchObject({ status: 400 })
	} finally {
		vi.unstubAllEnvs()
		vi.resetModules()
	}
})

test('MDX build exports YAML frontmatter', async () => {
	const output = await evaluate('---\ntitle: Example\n---\n\n# Hello', {
		...jsxRuntime,
		remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter],
	})
	expect(output.frontmatter).toEqual({ title: 'Example' })
})
