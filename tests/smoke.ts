// Run after npm run build. Only the temporary database is migrated and seeded.
import { cleanup, migrate } from './database'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { request, type APIRequestContext } from 'playwright'
import { baseStep, periods } from '../lib/domain'
import { pages, type Page } from '../lib/navigation'
import type { Preview } from '../lib/documents'
import type { Detail, Ledger, Logs, Workspace } from '../lib/queries'
import { form } from './forms'

async function checkHttp(client: APIRequestContext) {
  async function call(path: string, data?: unknown, status = 200) {
    const response = await client.fetch(path, { method: data ? 'POST' : 'GET', data, maxRedirects: 0 })
    assert.equal(response.status(), status, path + ' ' + (await response.text()).slice(0, 180))
    return response
  }
  async function json<T>(path: string, data?: unknown): Promise<T> {
    const response = await call('/api/' + path, data)
    assert.match(response.headers()['content-type'], /application\/json/)
    return response.json()
  }
  async function page(key: Page) {
    const path = key === 'home' ? '/' : '/' + key
    const html = await (await call(path)).text()
    assert.ok(html.includes('<h2>' + pages[key] + '</h2>'), path)
    assert.ok(!html.includes('当前身份没有访问权限'), path)
  }
  const workspace = () => json<Workspace>('workspace')
  const action = (input: unknown) => json<{ id: string }>('action', input)
  async function switchTo(user: string) {
    const login = await json<{ userId: string }>('auth', { demo: user })
    assert.equal(login.userId, user)
    const w = await workspace()
    assert.equal(w.me.id, user)
    return w
  }

  assert.match(await (await call('/login')).text(), /登录云帆费控/)
  await call('/api/workspace', undefined, 401)
  const redirect = await call('/api/demo', undefined, 303)
  assert.equal(redirect.headers().location, '/')
  await page('home')
  assert.equal((await workspace()).userId, 'manager')
  const login = await json<{ userId: string }>('auth', { email: 'staff@xinglan.cn', password: 'Yunfan@2026' })
  assert.equal(login.userId, 'staff')
  const staff = await workspace()
  assert.equal(staff.userId, 'staff')
  assert.equal(staff.demo.length, 6)
  assert.equal(staff.templates.length, 7)
  assert.ok(staff.docs.length && staff.budgets.length)
  for (const key of ['home', 'documents', 'invoices', 'loans'] as const) await page(key)
  console.log('200 登录、演示入口重定向后的工作台、单据、发票和借款页面')

  const d = form('DAILY', 12345)
  d.title = 'HTTP 验收报销'
  const preview = await json<Preview>('action', { op: 'preview', form: d })
  assert.ok(preview.route)
  assert.deepEqual(preview.route.plan.slice(0, 2).map(p => p.users), [['manager'], ['finance']])
  const { id } = await action({ op: 'submit', form: d })
  const detail = () => json<Detail>('documents/' + id)
  const submitted = await detail()
  assert.equal(submitted.status, 'SUBMITTED')
  assert.deepEqual(submitted.plan, preview.route.plan)
  for (const [i, node] of submitted.plan.entries()) {
    const reviewer = await switchTo(node.users[0])
    const todo = reviewer.docs.find(doc => doc.id === id)
    assert.ok(todo?.pending)
    await page(node.users[0] === 'finance' ? 'review' : 'approvals')
    const { version, step } = await detail()
    assert.equal(step, i)
    assert.equal((await action({ op: 'pass', id, version, comment: '验收通过' })).id, id)
  }
  const cashier = await switchTo('cashier')
  assert.equal(cashier.docs.find(doc => doc.id === id)?.status, 'PAYABLE')
  await page('payments')
  await action({ op: 'pay', id, version: (await detail()).version, reference: 'SMOKE-001' })
  const paid = await detail()
  assert.equal(paid.status, 'PAID')
  assert.equal(paid.payment?.amount, 12345)
  await switchTo('vp')
  await page('reports')
  console.log('200 预览、提交、详情、逐级审批、财务稽核、出纳付款及费用分析')

  const admin = await switchTo('admin')
  assert.ok(admin.flows.length && admin.standards.length && admin.roles.length)
  assert.ok(admin.report.some(line => line.code === paid.code && line.amount === 12345))
  assert.ok(paid.allocations.length)
  const ledger = await json<Ledger>('budget/' + paid.allocations[0].budgetId)
  assert.ok(ledger.some(e => e.documentId === id && e.action === '扣减' && e.deltaSpent === 12345))
  const config = (entity: string, data: object) => action({ op: 'config', entity, ...data })
  const { id: deptId } = await config('department', { name: '验收部门', parentId: 'company' })
  const center = await config('center', { name: '验收中心', code: 'SMOKE', deptId, ownerId: 'manager' })
  const role = await config('role', { name: '验收角色', permissions: ['CREATE'] })
  const user = await config('user', {
    name: '验收员工', email: 'smoke@example.com', grade: 'P5', centerId: center.id,
    managerId: 'manager', active: true, roles: [role.id], password: 'SmokeTest-2026',
  })
  const { id: subjectId } = await config('subject', { name: '验收科目', code: 'SMOKE', parentId: null, active: true })
  const standard = await config('standard', { subjectId, grade: '*', city: '*', ceiling: 10000, hard: true })
  const budget = await config('budget', {
    deptId, centerId: null, period: periods(staff.today)[0], subjectId, limit: 50000, hard: true, note: '验收编制',
  })
  const template = admin.templates.find(t => t.kind === 'CORP')!
  await config('template', { ...template, name: '验收对公付款' })
  const workflow = await config('workflow', {
    flow: { name: '验收审批', kinds: ['DAILY'], steps: [baseStep], enabled: true, priority: 3, cc: [] },
  })
  const updated = await workspace()
  assert.ok(updated.departments.some(dept => dept.id === deptId))
  assert.ok(updated.centers.some(c => c.id === center.id && c.deptId === deptId))
  assert.ok(updated.people.some(p => p.id === user.id && p.roles.some(r => r.id === role.id)))
  assert.ok(updated.subjects.some(s => s.id === subjectId))
  assert.ok(updated.standards.some(s => s.id === standard.id && s.subjectId === subjectId))
  assert.ok(updated.budgets.some(b => b.id === budget.id && b.limit === 50000))
  assert.ok(updated.templates.some(t => t.name === '验收对公付款' && t.version === template.version + 1))
  assert.ok(updated.flows.some(f => f.id === workflow.id))
  const logs = await json<Logs>('logs?q=' + encodeURIComponent('验收审批'))
  assert.ok(logs.rows.some(row => row.target === workflow.id && row.action === '配置审批流'))
  for (const key of ['organization', 'standards', 'templates', 'workflows', 'audit', 'budgets'] as const) await page(key)
  await switchTo('staff')
  const next = await json<Preview>('action', { op: 'preview', form: form() })
  assert.equal(next.route?.name, '验收审批')
  assert.equal((await client.delete('/api/auth')).status(), 200)
  await call('/api/workspace', undefined, 401)
  console.log('200 九类后台配置写入及回读、六个管理页面、预算流水、审计与退出登录')
}
