import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'

const commit = '0123456789012345678901234567890123456789'
let commitsLinked = false
let sourceMapsUploaded = false
const server = createServer(async (request, response) => {
	const chunks = []
	for await (const chunk of request) chunks.push(chunk)
	const body = Buffer.concat(chunks).toString()
	if (request.method === 'PUT' && body.includes('"refs"')) {
		const { refs } = JSON.parse(body)
		assert.deepEqual(refs, [{ repository: 'joshuagraber/jdg', commit }])
		commitsLinked = true
	}
	if (
		request.method === 'POST' &&
		request.url.includes('/artifactbundle/assemble/')
	) {
		sourceMapsUploaded = true
	}
	response.setHeader('content-type', 'application/json')
	response.end(
		JSON.stringify(
			request.method === 'GET' && request.url.endsWith('/chunk-upload/')
				? {
						url: `http://127.0.0.1:${server.address().port}/upload/`,
						chunkSize: 8388608,
						chunksPerRequest: 64,
						maxRequestSize: 33554432,
						hashAlgorithm: 'sha1',
						concurrency: 1,
						compression: [],
					}
				: {
						version: 'test-release',
						projects: [{ slug: 'test' }],
						state: 'ok',
						missingChunks: [],
					},
		),
	)
})

await new Promise((resolve, reject) => {
	server.once('error', reject)
	server.listen(0, '127.0.0.1', resolve)
})
try {
	const build = spawn('npm', ['run', 'build'], {
		stdio: 'inherit',
		env: {
			...process.env,
			NODE_ENV: 'production',
			SENTRY_URL: `http://127.0.0.1:${server.address().port}`,
			SENTRY_AUTH_TOKEN: 'test-token',
			SENTRY_ORG: 'test-org',
			SENTRY_PROJECT: 'test',
			COMMIT_SHA: commit,
			RELEASE_VERSION: 'test-release',
		},
	})
	const exitCode = await new Promise((resolve, reject) => {
		build.once('error', reject)
		build.once('exit', resolve)
	})
	assert.equal(exitCode, 0, 'Sentry-enabled build failed')
	assert.ok(commitsLinked, 'Sentry release did not receive the expected commit')
	assert.ok(sourceMapsUploaded, 'Sentry source map upload was not attempted')
} finally {
	server.close()
}
