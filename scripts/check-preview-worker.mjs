import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import Database from 'better-sqlite3'

// Run the built entry with plain Node, just like scripts/supervise.sh on Fly.
const directory = mkdtempSync(join(tmpdir(), 'jdg-worker-'))
const database = join(directory, 'main.sqlite')
const cache = join(directory, 'cache.sqlite')
const html = Buffer.from('<title>Worker smoke test</title>').toString('base64')
const url = 'data:text/html;base64,' + html

try {
	const db = new Database(database)
	db.exec(
		'CREATE TABLE HomeLink (id TEXT PRIMARY KEY, section TEXT, url TEXT, position INTEGER, createdAt INTEGER)',
	)
	db.prepare("INSERT INTO HomeLink VALUES ('fixture', 'writing', ?, 0, 0)").run(
		url,
	)
	db.close()

	const worker = spawn(process.execPath, ['server-build/worker.js'], {
		env: {
			...process.env,
			NODE_ENV: 'production',
			DATABASE_URL: 'file:' + database,
			DATABASE_PATH: database,
			CACHE_DATABASE_PATH: cache,
			LITEFS_DIR: directory,
			LINK_PREVIEW_REFRESH_STARTUP_DELAY_MS: '1',
			LINK_PREVIEW_REFRESH_INTERVAL_MS: '100',
		},
		stdio: ['ignore', 'pipe', 'inherit'],
		timeout: 15_000,
		killSignal: 'SIGKILL',
	})
	const closed = once(worker, 'close')
	let refreshes = 0
	try {
		for await (const line of createInterface({ input: worker.stdout })) {
			if (line.includes('Link preview refreshed') && ++refreshes === 2) break
		}
	} finally {
		worker.kill('SIGKILL')
		await closed
	}
	assert.equal(refreshes, 2, 'Worker must start and refresh on its next pass')
	const previews = new Database(cache, { readonly: true })
	const row = previews
		.prepare('SELECT value FROM cache WHERE key = ?')
		.get('link-preview:' + url)
	previews.close()
	assert.equal(JSON.parse(row.value).title, 'Worker smoke test')
} finally {
	rmSync(directory, { recursive: true, force: true })
}
