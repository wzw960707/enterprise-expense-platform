import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Prisma } from '@prisma/client'
import { act, approve, db, form, pay, preview, read, rejects, save } from './fixtures'
import { configure } from '../lib/config'
import { baseStep, day, periods } from '../lib/domain'
import { detail, ledger, workspace } from '../lib/queries'

const [year, quarter, month] = periods(day())
const annual = 'market-' + year + '-all'
const quarterly = 'market-' + quarter + '-all'
const monthly = 'market-' + month + '-all'
const travel = 'c-market-' + year + '-travel'
const office = 'market-' + year + '-office'

async function balances(id: string, frozen: number, spent: number) {
  const b = await db.budget.findUniqueOrThrow({ where: { id }, include: { holds: true, entries: true } })
  assert.equal(b.frozen, BigInt(frozen), id + ' 冻结')
  assert.equal(b.spent, BigInt(spent), id + ' 已用')
  assert.equal(b.holds.reduce((n, h) => n + h.amount, 0), frozen, id + ' 冻结明细')
  assert.equal(b.entries.reduce((n, e) => n + e.deltaFrozen, 0n), b.frozen, id + ' 冻结流水')
  assert.equal(b.entries.reduce((n, e) => n + e.deltaSpent, 0n), b.spent, id + ' 扣减流水')
  assert.equal(b.entries.reduce((n, e) => n + e.deltaLimit, 0n), b.limit, id + ' 额度流水')
}

async function adjust(id: string, limit: number, hard: boolean) {
  const budget = await db.budget.findUniqueOrThrow({ where: { id } })
  return configure('admin', { ...budget, entity: 'budget', limit, hard, note: '调整测试额度' })
}

test('按年、季、月及上级科目汇总部门与成本中心预算，付款时释放冻结并按提交快照扣减', async () => {
  const d = form('CORP', 10000, 'fare')
  d.lines.push({ ...d.lines[0], amount: 1500 }, { ...d.lines[0], amount: 2500, subjectId: 'service' })
  const id = await save(d)
  const amounts = { [annual]: 14000, [quarterly]: 14000, [monthly]: 14000, [travel]: 11500, [office]: 2500 }
  const doc = await detail('staff', id)
  assert.deepEqual(Object.fromEntries(doc.allocations.map(a => [a.budgetId, a.amount])), amounts)
  for (const [key, amount] of Object.entries(amounts)) await balances(key, amount, 0)
  await approve(id, 'manager', 'finance')
  await balances(annual, 14000, 0)
  // A new applicable budget must not affect a submitted document.
  const later = await configure('admin', {
    entity: 'budget', period: year, deptId: 'market', centerId: null, subjectId: 'fare',
    limit: 50000, hard: true, note: '后增科目预算',
  })
  await pay(id, 'BUDGET-01')
  for (const [key, amount] of Object.entries(amounts)) await balances(key, 0, amount)
  await balances(later.id, 0, 0)
  const entries = (await ledger('finance', annual)).filter(e => e.documentId === id)
  assert.deepEqual(entries.map(e => [e.action, e.deltaFrozen, e.deltaSpent, e.actorId]), [
    ['扣减', 0, 14000, 'cashier'], ['释放', -14000, 0, 'cashier'], ['冻结', 14000, 0, 'staff'],
  ])
  assert.equal((await workspace('staff')).report.reduce((n, l) => n + l.amount, 0), 14000)
})

test('刚性预算允许恰好用尽，超一分阻断，已有冻结或支出时不能调低至占用以下', async () => {
  await adjust(annual, 10000, true)
  const id = await save(form('DAILY', 10000))
  await balances(annual, 10000, 0)
  const blocked = await preview(form('DAILY', 1))
  assert.equal(blocked.route, null)
  assert.match(blocked.blocked.join(), /超预算/)
  await rejects(save(form('DAILY', 1)), 400, /超预算/)
  await rejects(adjust(annual, 9999, true), 400, /低于已用和冻结/)
  await approve(id, 'manager', 'finance')
  await pay(id, 'HARD-001')
  await rejects(adjust(annual, 9999, true), 400, /低于已用和冻结/)
  await balances(annual, 0, 10000)
})

test('柔性超预算提示并触发特批，撤回后释放全部预算且无实际扣减', async () => {
  await adjust(monthly, 9999, false)
  const d = form('TRAVEL', 10000, 'fare')
  const result = await preview(d)
  assert.deepEqual(result.blocked, [])
  assert.match(result.risks.join(), /超预算/)
  assert.deepEqual(result.route?.plan.map(s => s.name), ['部门主管审批', '财务合规初审', '超预算特批'])
  const id = await save(d)
  await approve(id, 'manager', 'finance')
  assert.equal((await read(id)).status, 'SUBMITTED')
  await balances(monthly, 10000, 0)
  await act(id, 'staff', 'withdraw')
  for (const key of [annual, quarterly, monthly, travel]) await balances(key, 0, 0)
  assert.equal(await db.payment.count(), 0)
  assert.deepEqual((await preview(form('DAILY', 9999))).risks, [])
})

test('按职级、城市和数量计算费用标准，超标风险可单独路由，刚性超标直接阻断', async () => {
  await configure('admin', {
    entity: 'workflow',
    flow: {
      name: '风险复核', enabled: true, priority: 2, kinds: ['TRAVEL'], cc: [],
      steps: [{ ...baseStep, name: '风险复核', rule: 'PERSON', value: 'vp', risk: true, over: 'no' }],
    },
  })
  const d = form('TRAVEL', 120000, 'hotel')
  d.lines[0].quantity = 2
  assert.deepEqual((await preview(d)).risks, [])
  d.lines[0].city = '杭州'
  const risk = await preview(d)
  assert.match(risk.risks.join(), /住宿费超标.*450\.00/)
  assert.equal(risk.route?.name, '风险复核')
  assert.deepEqual((await preview(d, 'manager')).risks, [])
  d.lines[0].city = ''
  await rejects(save(d), 400, /须填写发生城市/)
  await rejects(save(form('TRAVEL', 12001, 'meal')), 400, /出差餐补超标/)
  const split = form('TRAVEL', 1000, 'meal')
  split.lines.push({ ...split.lines[0] })
  split.invoices[0].amount = 2000
  assert.match((await preview(split)).risks.join(), /同城多行/)
})

test('事前申请获批后保留冻结，未使用时仅发起人可关闭并释放', async () => {
  const id = await save(form('REQUEST', 20000, 'stationery'))
  await rejects(act(id, 'staff', 'close'), 400, /不可关闭/)
  await approve(id, 'manager')
  assert.equal((await read(id)).status, 'APPROVED')
  for (const key of [annual, office]) await balances(key, 20000, 0)
  await rejects(pay(id, 'PRIOR-01'), 400, /待核销/)
  await rejects(act(id, 'zhou', 'close'), 403, /仅发起人/)
  await act(id, 'staff', 'close')
  assert.equal((await read(id)).status, 'CLOSED')
  for (const key of [annual, office]) await balances(key, 0, 0)
  await rejects(save({ ...form(), priorId: id }), 400, /事前申请不可关联/)
})

test('关联申请只增冻差额，不能重复占用，驳回仅释放差额和关联锁，重报后按实际金额结转', async () => {
  const priorId = await save(form('TRIP', 20000, 'fare'))
  await approve(priorId, 'manager')
  const claim = { ...form('TRAVEL', 25000, 'fare'), priorId }
  await rejects(save(claim, 'submit', 'zhou'), 400, /不可关联/)
  const extra = await preview(claim)
  assert.equal(extra.budgets.length, 4)
  assert.ok(extra.budgets.every(b => b.freeze === 5000))
  const id = await save(claim)
  assert.equal((await read(id)).priorLock, priorId)
  await balances(travel, 25000, 0)
  await rejects(save({ ...form('TRAVEL'), priorId }), 400, /已被其他单据占用/)
  await rejects(act(priorId, 'staff', 'close'), 400, /正在报销/)
  await act(id, 'manager', 'return', { comment: '重报' })
  const returned = await read(id)
  assert.equal(returned.priorLock, null)
  assert.equal((await read(priorId)).status, 'APPROVED')
  await balances(travel, 20000, 0)
  await save({ ...claim, id, version: returned.version })
  await approve(id, 'manager', 'finance')
  await pay(id, 'PRIOR-02')
  assert.equal((await read(priorId)).status, 'CLOSED')
  for (const key of [annual, quarterly, monthly, travel]) await balances(key, 0, 25000)
})

test('全由事前冻结覆盖的较小报销无新增冻结，付款时扣减实际金额并释放结余', async () => {
  const priorId = await save(form('REQUEST', 30000))
  await approve(priorId, 'manager')
  const id = await save({ ...form('DAILY', 10000), priorId })
  assert.equal(await db.hold.count({ where: { documentId: id } }), 0)
  await balances(annual, 30000, 0)
  await approve(id, 'manager', 'finance')
  await pay(id, 'PRIOR-03')
  assert.equal((await read(priorId)).status, 'CLOSED')
  await balances(annual, 0, 10000)
  assert.equal(await db.hold.count(), 0)
})

async function paidLoan(amount = 50000) {
  const id = await save(form('LOAN', amount))
  await approve(id, 'manager', 'finance')
  await pay(id, 'LOAN-ISSUED')
  return id
}

async function loanBalance(id: string, outstanding: number, reserved: number) {
  const loan = await read(id)
  assert.equal(loan.outstanding, outstanding)
  assert.equal(loan.reserved, reserved)
}

test('借款付款后才可冲销，仅限本人，按可用余额预占，撤回和驳回恢复余额', async () => {
  const loanId = await save(form('LOAN', 50000))
  const claim = { ...form('DAILY', 40000), loanId, offset: 30000 }
  await rejects(save(claim), 400, /关联借款无效/)
  await approve(loanId, 'manager', 'finance')
  await loanBalance(loanId, 0, 0)
  await pay(loanId, 'LOAN-PAID')
  await loanBalance(loanId, 50000, 0)
  await rejects(save(claim, 'submit', 'zhou'), 400, /关联借款无效/)
  const id = await save(claim)
  await loanBalance(loanId, 50000, 30000)
  await rejects(save({ ...form('REPAY', 20001), loanId, offset: 20001 }), 400, /余额不足/)
  const repay = await save({ ...form('REPAY', 20000), loanId, offset: 20000 })
  await loanBalance(loanId, 50000, 50000)
  await act(id, 'staff', 'withdraw')
  await loanBalance(loanId, 50000, 20000)
  await act(repay, 'manager', 'return', { comment: '回单有误' })
  await loanBalance(loanId, 50000, 0)
  await balances(annual, 0, 0)
})

test('部分冲销只付差额但按报销全额扣减预算，还款入账清零且不重复扣预算', async () => {
  const loanId = await paidLoan()
  await balances(annual, 0, 0)
  const id = await save({ ...form('TRAVEL', 40000, 'fare'), loanId, offset: 30000 })
  await approve(id, 'manager', 'finance')
  await loanBalance(loanId, 50000, 30000)
  await pay(id, 'CLAIM-01')
  await loanBalance(loanId, 20000, 0)
  await balances(annual, 0, 40000)
  const repay = await save({ ...form('REPAY', 20000), loanId, offset: 20000 })
  await approve(repay, 'manager', 'finance')
  await pay(repay, 'REPAY-01')
  await loanBalance(loanId, 0, 0)
  await balances(annual, 0, 40000)
  for (const [documentId, direction, amount, offset] of [
    [loanId, 'OUT', 50000, 0], [id, 'OUT', 10000, 30000], [repay, 'IN', 20000, 20000],
  ] as const) {
    const payment = await db.payment.findUniqueOrThrow({ where: { documentId } })
    assert.deepEqual([payment.direction, payment.amount, payment.offset], [direction, amount, offset])
    assert.equal((await read(documentId)).status, 'PAID')
  }
  await rejects(save({ ...form('DAILY', 1), loanId, offset: 1 }), 400, /余额不足/)
  assert.equal(await db.audit.count({ where: { documentId: loanId, action: '借款冲销' } }), 2)
})

test('全额冲销可核销零实付，仍需登记凭证并结转预算', async () => {
  const loanId = await paidLoan(12345)
  const id = await save({ ...form('DAILY', 12345), loanId, offset: 12345 })
  await approve(id, 'manager', 'finance')
  await pay(id, 'FULL-OFFSET')
  const doc = await detail('staff', id)
  assert.equal(doc.payment?.amount, 0)
  assert.equal(doc.payment?.reference, 'FULL-OFFSET')
  await loanBalance(loanId, 0, 0)
  await balances(annual, 0, 12345)
})

test('付款末尾预算扣减失败，回滚付款、冻结释放、借款冲销、申请关闭及审计，原凭证可重试', async () => {
  const loanId = await paidLoan()
  const priorId = await save(form('REQUEST', 20000))
  await approve(priorId, 'manager')
  const id = await save({ ...form('DAILY', 30000), priorId, loanId, offset: 10000 })
  await approve(id, 'manager', 'finance')
  // Append a nonexistent budget so the failure occurs after valid deductions.
  const { allocations } = await detail('staff', id)
  assert.ok(allocations.length)
  await db.document.update({
    where: { id }, data: { allocations: [...allocations, { budgetId: 'missing-budget', amount: 1 }] },
  })
  const snapshot = async () => ({
    docs: await db.document.findMany({ orderBy: { id: 'asc' } }),
    budgets: await db.budget.findMany({ orderBy: { id: 'asc' } }),
    holds: await db.hold.findMany({ orderBy: [{ budgetId: 'asc' }, { documentId: 'asc' }] }),
    entries: await db.budgetEntry.findMany({ orderBy: { id: 'asc' } }),
    payments: await db.payment.findMany(),
    logs: await db.audit.findMany({ orderBy: { id: 'asc' } }),
  })
  const before = await snapshot()
  await assert.rejects(pay(id, 'RETRY-01'), error =>
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025')
  assert.deepEqual(await snapshot(), before)
  await db.document.update({ where: { id }, data: { allocations } })
  await pay(id, 'RETRY-01')
  await loanBalance(loanId, 40000, 0)
  await balances(annual, 0, 30000)
  assert.equal((await read(priorId)).status, 'CLOSED')
  assert.equal((await read(id)).status, 'PAID')
})
