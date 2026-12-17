import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'

const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
	encoding: 'utf8',
}).trim()
let commitsLinked = false
let sourceMapsUploaded = false
let building = false
let buildTriedToSetCommits = false
const server = createServer(async (request, response) => {
	const chunks = []
	for await (const chunk of request) chunks.push(chunk)
	const body = Buffer.concat(chunks).toString()
	if (
		building &&
		(request.url.includes('/repos/') ||
			body.includes('"refs"') ||
			body.includes('"commits"'))
	) {
		buildTriedToSetCommits = true
	}
	if (
		request.method === 'PUT' &&
		request.url === '/api/0/organizations/test-org/releases/test-release/' &&
		body.includes('"commits"')
	) {
		const { commits } = JSON.parse(body)
		commitsLinked = commits.some(
			(entry) => entry.id === commit && entry.repository === 'origin',
		)
	}
	if (
		request.method === 'POST' &&
		request.url.includes('/artifactbundle/assemble/')
	) {
		sourceMapsUploaded = JSON.parse(body).version === 'test-release'
	}
	response.setHeader('content-type', 'application/json')
	if (request.url.includes('/previous-with-commits/')) {
		response.writeHead(404)
		response.end('{}')
		return
	}
	if (request.url.includes('/repos/')) {
		response.end('[]')
		return
	}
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
						dateCreated: '2026-01-01T00:00:00Z',
						projects: [{ slug: 'test', name: 'test' }],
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
	const env = {
		...process.env,
		NODE_ENV: 'production',
		SENTRY_URL: `http://127.0.0.1:${server.address().port}`,
		SENTRY_AUTH_TOKEN: 'test-token',
		SENTRY_ORG: 'test-org',
		SENTRY_PROJECT: 'test',
		COMMIT_SHA: commit,
		RELEASE_VERSION: 'test-release',
	}
	async function run(command, args) {
		const child = spawn(command, args, { stdio: 'inherit', env })
		const exitCode = await new Promise((resolve, reject) => {
			child.once('error', reject)
			child.once('exit', resolve)
		})
		assert.equal(exitCode, 0, `${command} failed`)
	}
	await run('sh', ['scripts/create-sentry-release.sh'])
	assert.ok(commitsLinked, 'Sentry release did not receive the expected commit')
	building = true
	await run('npm', ['run', 'build'])
	assert.ok(!buildTriedToSetCommits, 'Build attempted to associate commits')
	assert.ok(sourceMapsUploaded, 'Sentry source map upload was not attempted')
} finally {
	server.close()
}
