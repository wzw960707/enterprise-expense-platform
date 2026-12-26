import { cleanup, database, migrate } from './database'
import assert from 'node:assert/strict'
import { copyFileSync } from 'node:fs'
import { after, before, beforeEach } from 'node:test'
import { db, DomainError } from '../lib/db'
import { runAction } from '../lib/documents'
import type { DocForm } from '../lib/domain'
import { initialize } from '../prisma/seed'

export { db, runAction }
export { form } from './forms'

// Migrate and seed once. Restore only the closed SQLite file between tests,
// allowing every action to commit or roll back its real transaction.
const baseline = database + '.baseline'
before(async () => {
  migrate()
  const files = await db.$queryRaw<{ name: string, file: string }[]>`PRAGMA database_list`
  assert.equal(files.find(row => row.name === 'main')?.file, database)
  await db.$transaction(tx => initialize(tx, 'unused', true))
  await db.$disconnect()
  copyFileSync(database, baseline)
})

beforeEach(async () => {
  await db.$disconnect()
  copyFileSync(baseline, database)
})

after(async () => {
  try {
    await db.$disconnect()
  } finally {
    cleanup()
  }
})

export function rejects(action: Promise<unknown>, status: number, message: RegExp) {
  return assert.rejects(action, error => {
    assert.ok(error instanceof DomainError, String(error))
    assert.equal(error.status, status)
    assert.match(error.message, message)
    return true
  })
}

export function read(id: string) {
  return db.document.findUniqueOrThrow({ where: { id } })
}

export async function preview(form: DocForm, user = 'staff') {
  const result = await runAction(user, { op: 'preview', form })
  assert.ok(result.budgets)
  return result
}

export async function save(form: DocForm, op: 'submit' | 'draft' = 'submit', user = 'staff') {
  const result = await runAction(user, { op, form })
  assert.ok(result.id)
  return result.id
}

type Decision = 'pass' | 'return' | 'add' | 'transfer' | 'withdraw' | 'close' | 'pay'

export async function act(id: string, user: string, op: Decision,
  options: { comment?: string, target?: string, back?: number, reference?: string } = {}) {
  const { version } = await read(id)
  await runAction(user, { id, version, op, comment: '', ...options })
}

export async function approve(id: string, ...users: string[]) {
  for (const user of users) await act(id, user, 'pass')
}

export function pay(id: string, reference: string) {
  return act(id, 'cashier', 'pay', { reference })
}
