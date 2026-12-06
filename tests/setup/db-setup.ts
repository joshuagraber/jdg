import path from 'node:path'
import fsExtra from 'fs-extra'
import { afterAll, beforeEach } from 'vitest'
import { BASE_DATABASE_PATH } from './global-setup.ts'

const databaseFile = `./tests/prisma/data.${process.env.VITEST_POOL_ID || 0}.db`
const databasePath = path.join(process.cwd(), databaseFile)
process.env.DATABASE_URL = `file:${databasePath}`

async function disconnectDatabase() {
	// Import Prisma after setting DATABASE_URL to select the test database.
	const { prisma } = await import('#app/utils/db.server.ts')
	await prisma.$disconnect()
}

beforeEach(async () => {
	// Close pooled SQLite connections before replacing the database file.
	await disconnectDatabase()
	await fsExtra.copyFile(BASE_DATABASE_PATH, databasePath)
})

afterAll(async () => {
	await disconnectDatabase()
	await fsExtra.remove(databasePath)
})
