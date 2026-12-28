import { z } from 'zod'

const schema = z.object({
	NODE_ENV: z.enum(['production', 'development', 'test'] as const),
	DATABASE_PATH: z.string(),
	DATABASE_URL: z.string(),
	SESSION_SECRET: z.string(),
	INTERNAL_COMMAND_TOKEN: z.string(),
	HONEYPOT_SECRET: z.string(),
	CACHE_DATABASE_PATH: z.string(),
	SENTRY_DSN: z.string(),
	LIGHTWEIGHT_PUBLIC_PAGES: z.enum(['0', '1']).optional(),
	COMMIT_SHA: z.string().optional(),
	RELEASE_VERSION: z.string().optional(),
	RESEND_API_KEY: z.string(),
	// If you plan to use GitHub auth, remove the default:
	GITHUB_CLIENT_ID: z.string().default('MOCK_GITHUB_CLIENT_ID'),
	GITHUB_CLIENT_SECRET: z.string().default('MOCK_GITHUB_CLIENT_SECRET'),
	GITHUB_TOKEN: z.string().default('MOCK_GITHUB_TOKEN'),
	ALLOW_INDEXING: z.enum(['true', 'false']).optional(),
	ASSET_BASE_URL: z.string().optional(),
	AWS_REGION: z.string(),
	AWS_ACCESS_KEY_ID: z.string(),
	AWS_SECRET_ACCESS_KEY: z.string(),
})

declare global {
	namespace NodeJS {
		interface ProcessEnv extends z.infer<typeof schema> {}
	}
}

export function lightweightPublicPages() {
	return (
		Boolean(import.meta.env?.WHEEL_MONITOR) &&
		process.env.LIGHTWEIGHT_PUBLIC_PAGES !== '0'
	)
}

export function init() {
	const parsed = schema.safeParse(process.env)

	if (parsed.success === false) {
		console.error(
			'❌ Invalid environment variables:',
			parsed.error.flatten().fieldErrors,
		)

		throw new Error('Invalid environment variables')
	}
}

/**
 * This is used in both `entry.server.ts` and `root.tsx` to ensure that
 * the environment variables are set and globally available before the app is
 * started.
 *
 * NOTE: Do *not* add any environment variables in here that you do not wish to
 * be included in the client.
 * @returns all public ENV variables
 */
export function getEnv() {
	return {
		MODE: process.env.NODE_ENV,
		SENTRY_DSN: process.env.SENTRY_DSN ?? '',
		COMMIT_SHA: process.env.COMMIT_SHA ?? '',
		RELEASE_VERSION: process.env.RELEASE_VERSION ?? '',
		ALLOW_INDEXING: process.env.ALLOW_INDEXING ?? 'true',
		ASSET_BASE_URL: process.env.ASSET_BASE_URL ?? '',
	}
}

type ENV = ReturnType<typeof getEnv>

declare global {
	var ENV: ENV
	interface Window {
		ENV: ENV
	}
}
