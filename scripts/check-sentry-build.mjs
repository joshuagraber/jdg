import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { SourceMap } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { globSync } from 'glob'

const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
	encoding: 'utf8',
}).trim()
let commitsLinked = false
const uploaded = new Map()
const archives = new Set()
const directory = mkdtempSync(join(tmpdir(), 'jdg-sentry-'))
let building = false
let buildTriedToSetCommits = false
const server = createServer(async (request, response) => {
	const chunks = []
	for await (const chunk of request) chunks.push(chunk)
	response.setHeader('content-type', 'application/json')
	if (request.url === '/upload/') {
		const form = await new Response(Buffer.concat(chunks), {
			headers: { 'content-type': request.headers['content-type'] },
		}).formData()
		for (const file of form.getAll('file')) {
			uploaded.set(file.name, Buffer.from(await file.arrayBuffer()))
		}
		response.end('{}')
		return
	}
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
		// Request the actual archive instead of acknowledging an empty upload.
		const { chunks, version, dist } = JSON.parse(body)
		const missingChunks = chunks.filter((id) => !uploaded.has(id))
		if (missingChunks.length) {
			response.end(JSON.stringify({ state: 'not_found', missingChunks }))
			return
		}
		if (version === 'test-release' && dist === commit) {
			const archive = join(directory, archives.size + '.zip')
			writeFileSync(
				archive,
				Buffer.concat(chunks.map((id) => uploaded.get(id))),
			)
			archives.add(archive)
		}
	}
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

function checkEditorUpload() {
	const [file] = globSync('build/client/assets/wheel-island-*.js')
	const script = readFileSync(file, 'utf8')
	assert.doesNotMatch(script, /sourceMappingURL=/)
	const id = script.match(/sentry-dbid-([a-f0-9-]{36})/)?.[1]
	assert.ok(id, 'Missing standalone editor debug ID')
	for (const archive of archives) {
		const read = (name) =>
			execFileSync('unzip', ['-p', archive, name], {
				encoding: 'utf8',
				maxBuffer: 16 * 1024 * 1024,
			})
		const { files } = JSON.parse(read('manifest.json'))
		const js = Object.keys(files).find(
			(name) => name.endsWith('.js') && files[name].headers['debug-id'] === id,
		)
		if (!js) continue
		assert.ok(read(js).startsWith(script.trimEnd()))
		const map = JSON.parse(read(js + '.map'))
		assert.equal(map.debug_id, id)
		const sourceMap = new SourceMap(map)
		for (const [error, source] of [
			['Wheel poem persistence request failed', 'wheel-island.tsx'],
			['Mathews algorithm persistence request failed', 'MathewsApp.tsx'],
		]) {
			const offset = script.indexOf(error)
			assert.ok(offset >= 0)
			const lines = script.slice(0, offset).split('\n')
			const entry = sourceMap.findEntry(lines.length - 1, lines.at(-1).length)
			assert.ok(entry.originalSource.endsWith('/' + source))
			const original =
				map.sourcesContent[map.sources.indexOf(entry.originalSource)]
			assert.ok(original.split('\n')[entry.originalLine].includes(error))
		}
		return
	}
	assert.fail('Standalone editor missing from Sentry upload')
}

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
	assert.ok(archives.size, 'Sentry did not receive release artifacts')
	assert.deepEqual(globSync('build/client/**/*.map'), [])
	if (env.WHEEL_ISLAND !== '0') checkEditorUpload()
} finally {
	server.close()
	rmSync(directory, { recursive: true, force: true })
}
