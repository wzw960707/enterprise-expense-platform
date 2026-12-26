// Import before the application creates its singleton Prisma client. Each test
// file runs in its own process, and never uses the database from .env.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const directory = mkdtempSync(join(tmpdir(), 'yunfan-test-'))
export const database = join(directory, 'test.db')
process.env.DATABASE_URL = pathToFileURL(database).href
process.env.DEMO_MODE = 'true'
process.env.COOKIE_SECURE = 'false'

export function migrate() {
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
}

export function cleanup() {
  rmSync(directory, { recursive: true, force: true })
}
