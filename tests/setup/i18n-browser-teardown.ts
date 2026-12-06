import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, basename } from 'node:path'

export default async function teardown() {
	const dir = process.env.I18N_TEST_DIR
	if (
		dir &&
		dirname(dir) === tmpdir() &&
		basename(dir).startsWith('jdg-i18n-')
	) {
		await rm(dir, { recursive: true, force: true })
	}
}
