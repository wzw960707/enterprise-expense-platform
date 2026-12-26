import assert from 'node:assert/strict'
import { test } from 'node:test'
import { act, approve, db, form, preview, read, rejects, save } from './fixtures'
import { configure } from '../lib/config'
import { baseStep, type Step } from '../lib/domain'
import { matches } from '../lib/workflow'

const step = (name: string, props: Partial<Step> = {}): Step => ({ ...baseStep, name, ...props })

async function install(steps: Step[], cc: string[] = []) {
  return configure('admin', {
    op: 'config', entity: 'workflow',
    flow: { name: '专项审批', enabled: true, priority: 2, kinds: ['DAILY'], steps, cc },
  })
}

async function tasks(documentId: string, cycle = 1) {
  const rows = await db.task.findMany({
    where: { documentId, cycle }, orderBy: [{ step: 'asc' }, { userId: 'asc' }],
  })
  return rows.map(t => [t.step, t.userId, t.status, t.extra])
}

async function group(mode: Step['mode']) {
  await db.user.update({ where: { id: 'zhou' }, data: { roles: { connect: { id: 'leader' } } } })
  await install([
    step('主管组', { rule: 'ROLE', value: 'leader', mode }),
    step('财务复核', { rule: 'PERSON', value: 'finance' }),
  ])
  return save(form())
}

test('节点条件取交集，金额上下界均含本数，零上限不限额', () => {
  const rule = step('特批', { kind: 'TRIP', dept: 'market', min: 10, max: 20, over: 'yes', risk: true })
  const context = { kind: 'TRIP', deptId: 'market', total: 10, over: true, risk: true }
  assert.ok(matches(rule, context))
  assert.ok(matches(rule, { ...context, total: 20 }))
  for (const change of [{ kind: 'LOAN' }, { deptId: 'sales' }, { total: 9 }, { total: 21 }, { risk: false }, { over: false }]) {
    assert.equal(matches(rule, { ...context, ...change }), false, JSON.stringify(change))
  }
  assert.ok(matches({ ...rule, over: 'no', max: 0 }, { ...context, over: false, total: 999999 }))
  assert.equal(matches({ ...rule, over: 'no' }, context), false)
  assert.ok(matches(baseStep, { ...context, risk: false, over: false }))
})

test('按优先级选择首个命中流程，跳过无匹配节点和已停用的流程', async () => {
  const { id } = await install([step('限定金额', { min: 50000 })])
  assert.equal((await preview(form('DAILY', 49999))).route?.name, '报销与付款审批')
  assert.equal((await preview(form('DAILY', 50000))).route?.name, '专项审批')
  assert.equal((await preview(form('TRAVEL', 50000))).route?.name, '报销与付款审批')
  assert.equal((await preview(form('DAILY', 50000), 'finance')).route?.name, '总部与财务专用审批')
  await db.workflow.update({ where: { id }, data: { enabled: false } })
  assert.equal((await preview(form('DAILY', 50000))).route?.name, '报销与付款审批')
  await db.workflow.updateMany({ data: { enabled: false } })
  await rejects(save(form()), 400, /未匹配启用的审批流程/)
  assert.equal(await db.document.count(), 0)
})

test('解析直属、向上两级、成本中心负责人、角色和指定人员，抄送去重', async () => {
  await db.costCenter.update({ where: { id: 'c-market' }, data: { ownerId: 'finance' } })
  await install([
    step('主管'), step('上两级', { rule: 'UP', value: '2' }), step('负责人', { rule: 'OWNER' }),
    step('财务', { rule: 'ROLE', value: 'reviewer' }), step('指定', { rule: 'PERSON', value: 'vp' }),
  ], ['admin', 'admin', 'zhao'])
  const d = form()
  const route = (await preview(d)).route
  assert.deepEqual(route?.plan.map(p => p.users), [['manager'], ['vp'], ['finance'], ['finance'], ['vp']])
  const id = await save(d)
  assert.deepEqual((await read(id)).plan, route?.plan)
  const copies = await db.copy.findMany({ where: { documentId: id } })
  assert.deepEqual(copies.map(c => c.userId).sort(), ['admin', 'zhao'])
  await approve(id, 'manager', 'vp', 'finance', 'finance', 'vp')
  assert.equal((await read(id)).status, 'PAYABLE')
})

test('角色路由排除本人、停用人员和无审批权限者，不允许空节点自动通过', async () => {
  await db.user.update({ where: { id: 'staff' }, data: { roles: { connect: { id: 'leader' } } } })
  await db.user.update({ where: { id: 'manager' }, data: { roles: { connect: { id: 'employee' } } } })
  await db.user.update({ where: { id: 'vp' }, data: { active: false, roles: { connect: { id: 'employee' } } } })
  await install([step('员工复核', { rule: 'ROLE', value: 'employee' })])
  assert.deepEqual((await preview(form())).route?.plan[0].users, ['manager'])
  await db.user.update({ where: { id: 'manager' }, data: { active: false } })
  await rejects(save(form()), 400, /员工复核.*没有可用审批人/)
  assert.equal(await db.task.count(), 0)
})

test('会签全部同意才开启下一步，拒绝抢先审批和重复审批', async () => {
  const id = await group('AND')
  assert.deepEqual(await tasks(id), [
    [0, 'manager', 'PENDING', false], [0, 'zhou', 'PENDING', false], [1, 'finance', 'WAIT', false],
  ])
  await rejects(act(id, 'finance', 'pass'), 403, /无待处理/)
  await approve(id, 'manager')
  assert.equal((await read(id)).step, 0)
  await rejects(act(id, 'manager', 'pass'), 403, /无待处理/)
  await rejects(act(id, 'zhou', 'add', { target: 'manager' }), 400, /已参与/)
  await approve(id, 'zhou')
  assert.equal((await read(id)).step, 1)
  assert.deepEqual(await tasks(id), [
    [0, 'manager', 'APPROVED', false], [0, 'zhou', 'APPROVED', false], [1, 'finance', 'PENDING', false],
  ])
  await approve(id, 'finance')
  assert.equal((await read(id)).status, 'PAYABLE')
})

test('或签任一原审批人通过即跳过同组其他人，仍须等加签人同意', async () => {
  const id = await group('OR')
  await act(id, 'manager', 'add', { target: 'vp', comment: '请复核' })
  await approve(id, 'zhou')
  assert.deepEqual(await tasks(id), [
    [0, 'manager', 'SKIPPED', false], [0, 'vp', 'PENDING', true],
    [0, 'zhou', 'APPROVED', false], [1, 'finance', 'WAIT', false],
  ])
  await rejects(act(id, 'manager', 'pass'), 403, /无待处理/)
  await approve(id, 'vp', 'finance')
  assert.equal((await read(id)).status, 'PAYABLE')
})

test('加签先通过不替代原或签，转签加签任务保持必签属性', async () => {
  const id = await group('OR')
  await act(id, 'manager', 'add', { target: 'vp' })
  await act(id, 'vp', 'transfer', { target: 'finance', comment: '请代审' })
  await rejects(act(id, 'vp', 'pass'), 403, /无待处理/)
  await approve(id, 'finance')
  assert.deepEqual(await tasks(id), [
    [0, 'finance', 'APPROVED', true], [0, 'manager', 'PENDING', false],
    [0, 'vp', 'TRANSFERRED', true], [0, 'zhou', 'PENDING', false], [1, 'finance', 'WAIT', false],
  ])
  await approve(id, 'manager', 'finance')
  assert.equal((await read(id)).status, 'PAYABLE')
})

test('转签移交待办，拒绝本人、发起人、重复和无权限的目标', async () => {
  const id = await group('AND')
  for (const target of ['staff', 'manager']) {
    await rejects(act(id, 'manager', 'transfer', { target }), 400, /其他审批人/)
  }
  await rejects(act(id, 'manager', 'transfer', { target: 'zhou' }), 400, /已参与/)
  await rejects(act(id, 'manager', 'add', { target: 'cashier' }), 400, /无审批权限/)
  assert.equal((await read(id)).version, 0)
  await act(id, 'manager', 'transfer', { target: 'vp', comment: '业务移交' })
  await rejects(act(id, 'manager', 'pass'), 403, /无待处理/)
  await approve(id, 'zhou')
  assert.deepEqual(await tasks(id), [
    [0, 'manager', 'TRANSFERRED', false], [0, 'vp', 'PENDING', false],
    [0, 'zhou', 'APPROVED', false], [1, 'finance', 'WAIT', false],
  ])
  await approve(id, 'vp', 'finance')
  const transfer = await db.task.findFirstOrThrow({ where: { documentId: id, status: 'TRANSFERRED' } })
  assert.ok(transfer.actedAt)
  assert.equal(transfer.comment, '业务移交')
  assert.equal((await read(id)).status, 'PAYABLE')
})

test('驳回到中间节点沿用提交时的路线，只重开指定节点及后续，保留原占用', async () => {
  const id = await save(form('DAILY', 1_000_000))
  const holds = await db.hold.findMany({ where: { documentId: id }, orderBy: { budgetId: 'asc' } })
  assert.ok(holds.length)
  await approve(id, 'manager', 'finance')
  await db.workflow.update({ where: { id: 'claim' }, data: { steps: [baseStep] } })
  await act(id, 'vp', 'return', { back: 1, comment: '请复核票据' })
  const doc = await read(id)
  assert.equal(doc.status, 'SUBMITTED')
  assert.equal(doc.cycle, 2)
  assert.equal(doc.step, 1)
  assert.deepEqual(await tasks(id), [
    [0, 'manager', 'APPROVED', false], [1, 'finance', 'APPROVED', false], [2, 'vp', 'REJECTED', false],
  ])
  assert.deepEqual(await tasks(id, 2), [[1, 'finance', 'PENDING', false], [2, 'vp', 'WAIT', false]])
  assert.deepEqual(await db.hold.findMany({ where: { documentId: id }, orderBy: { budgetId: 'asc' } }), holds)
  assert.ok((await db.invoice.findFirstOrThrow({ where: { documentId: id } })).occupied)
  await approve(id, 'finance', 'vp')
  assert.equal((await read(id)).status, 'PAYABLE')
})

test('驳回到首节点取消旧轮待办，非法退回在任务写入后回滚', async () => {
  const id = await save(form('DAILY', 1_000_000))
  await approve(id, 'manager')
  const before = await db.task.findMany({ where: { documentId: id }, orderBy: { id: 'asc' } })
  await rejects(act(id, 'finance', 'return', { comment: '  ' }), 400, /驳回原因/)
  await rejects(act(id, 'finance', 'return', { comment: '无效退回', back: 1 }), 400, /之前的节点/)
  assert.deepEqual(await db.task.findMany({ where: { documentId: id }, orderBy: { id: 'asc' } }), before)
  assert.equal(await db.audit.count({ where: { documentId: id, action: '驳回' } }), 0)
  assert.equal((await read(id)).version, 1)
  await act(id, 'finance', 'return', { comment: '主管重审', back: 0 })
  assert.deepEqual(await tasks(id), [
    [0, 'manager', 'APPROVED', false], [1, 'finance', 'REJECTED', false], [2, 'vp', 'CANCELLED', false],
  ])
  assert.deepEqual(await tasks(id, 2), [
    [0, 'manager', 'PENDING', false], [1, 'finance', 'WAIT', false], [2, 'vp', 'WAIT', false],
  ])
})

test('移除在途审批权限的配置事务回滚，后续任务仍可办理', async () => {
  const id = await save(form())
  const role = await db.role.findUniqueOrThrow({ where: { id: 'reviewer' } })
  await rejects(configure('admin', {
    entity: 'role', id: role.id, name: '停用初审', permissions: ['REVIEW'],
  }), 400, /在途审批/)
  assert.deepEqual(await db.role.findUnique({ where: { id: role.id } }), role)
  assert.equal(await db.audit.count({ where: { action: '配置角色' } }), 0)
  await approve(id, 'manager', 'finance')
  assert.equal((await read(id)).status, 'PAYABLE')
})
