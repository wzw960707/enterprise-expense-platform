import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  baseStep, checkForm, day, docSchema, editable, fieldSchema, periods,
  stepSchema, toCents, workflowSchema, type DocForm, type Field,
} from '../lib/domain'
import { form } from './forms'

test('金额转分不丢精度，拒绝小数分、负值、指数和超过上限的单据合计', () => {
  assert.equal(toCents('0.29'), 29)
  assert.equal(toCents('19.9'), 1990)
  for (const invalid of ['1.001', '-1', '1e3', 'NaN']) assert.equal(toCents(invalid), -1)
  const d = form('DAILY', 2_000_000_000)
  assert.ok(docSchema.safeParse(d).success)
  assert.equal(checkForm(d, [], true), undefined)
  d.lines.push({ ...d.lines[0], amount: 1 })
  assert.equal(checkForm(d, [], true), '单据总额超出范围')
})

test('业务日期按东八区切换，季度和跨年预算期间正确', () => {
  assert.equal(day(new Date('2026-12-31T15:59:59Z')), '2026-12-31')
  assert.equal(day(new Date('2026-12-31T16:00:00Z')), '2027-01-01')
  assert.deepEqual(periods('2026-03-31'), ['2026', '2026-Q1', '2026-03'])
  assert.deepEqual(periods('2026-04-01'), ['2026', '2026-Q2', '2026-04'])
  assert.deepEqual(periods('2026-12-31'), ['2026', '2026-Q4', '2026-12'])
})

test('单据结构校验日期、行数、数量、金额、发票号和抬头，规范化合法输入', () => {
  const d = form()
  const line = d.lines[0], invoice = d.invoices[0]
  const invalid = [
    { kind: 'UNKNOWN' }, { date: '2026-02-29' }, { lines: Array(101).fill(line) },
    ...[0, 1.5, 10000].map(quantity => ({ lines: [{ ...line, quantity }] })),
    ...[-1, 0.5, 2_000_000_001].map(amount => ({ lines: [{ ...line, amount }] })),
    ...[{ number: 'XX' }, { number: 'AB*45' }, { seller: ' ' }, { date: '2026-13-01' }, { amount: 0 }]
      .map(change => ({ invoices: [{ ...invoice, ...change }] })),
  ]
  for (const change of invalid) {
    assert.equal(docSchema.safeParse({ ...d, ...change }).success, false, JSON.stringify(change))
  }
  const valid = docSchema.parse({ ...d, title: '  合同费用  ', invoices: [{ ...invoice, number: ' ab-cd ' }] })
  assert.equal(valid.title, '合同费用')
  assert.equal(valid.invoices[0].number, 'AB-CD')
})

test('提交校验覆盖空标题、缺失明细、发票不足、未来开票和规范化后的重复发票', () => {
  const d = form()
  const invoice = d.invoices[0]
  const cases: [Partial<DocForm>, RegExp][] = [
    [{ title: '   ' }, /标题/],
    [{ lines: [] }, /科目/],
    [{ lines: [{ ...d.lines[0], amount: 0 }] }, /金额/],
    [{ invoices: [{ ...invoice, amount: invoice.amount - 1 }] }, /发票合计/],
    [{ invoices: [{ ...invoice, date: '9999-12-31' }] }, /开票日期/],
    [{ invoices: [{ ...invoice, number: 'A--1' }] }, /发票号码/],
    [{ invoices: [{ ...invoice, number: 'ab-cd' }, { ...invoice, number: 'ABCD' }] }, /重复/],
  ]
  for (const [change, message] of cases) assert.match(checkForm({ ...d, ...change }, [], true) ?? '', message)
})

test('模板字段支持必填、下拉、数字、金额、日期及起止顺序校验', () => {
  const fields: Field[] = (['text', 'select', 'number', 'money', 'date'] as const).map(type => ({
    key: type, type, label: type, required: true, options: type === 'select' ? ['A'] : [],
  }))
  const d = form('TRIP')
  Object.assign(d.fields, { text: '费用', select: 'A', number: '-1.2', money: '0.01', date: '2024-02-29' })
  assert.equal(checkForm(d, fields, false), undefined)
  for (const [key, value] of Object.entries({ text: ' ', select: 'B', number: '1e4', money: '0.009', date: '2025-02-29' })) {
    const issue = checkForm({ ...d, fields: { ...d.fields, [key]: value } }, fields, false)
    assert.ok(issue?.includes(key), key)
  }
  d.fields.end = '2000-01-01'
  assert.match(checkForm(d, fields, false) ?? '', /结束日期/)
  assert.equal(fieldSchema.safeParse({ ...fields[0], key: 'constructor' }).success, false)
  assert.equal(fieldSchema.safeParse({ ...fields[1], options: [] }).success, false)
})

test('冲销必须与借款和单据类型匹配，还款必须全额冲销', () => {
  const invalid: Partial<DocForm>[] = [
    { loanId: 'loan' }, { offset: 1 }, { loanId: 'loan', offset: 101 },
    { kind: 'CORP', loanId: 'loan', offset: 100 },
    { kind: 'LOAN', priorId: 'request' },
    { kind: 'REPAY' }, { kind: 'REPAY', loanId: 'loan', offset: 99 },
  ]
  for (const change of invalid) assert.ok(checkForm({ ...form('DAILY', 100), ...change }, [], false))
  assert.equal(checkForm({ ...form('REPAY', 100), loanId: 'loan', offset: 100 }, [], false), undefined)
})

test('审批流要求有效主管层级、金额区间和至少一个适用类型及节点', () => {
  const flow = { name: '审批', priority: 1, enabled: true, kinds: ['TRIP'], steps: [baseStep], cc: [] }
  assert.ok(workflowSchema.safeParse(flow).success)
  for (const change of [{ kinds: [] }, { steps: [] }, { priority: 0 }]) {
    assert.equal(workflowSchema.safeParse({ ...flow, ...change }).success, false)
  }
  for (const change of [{ min: 2, max: 1 }, { rule: 'UP', value: '0' }, { rule: 'UP', value: '10' }]) {
    assert.equal(stepSchema.safeParse({ ...baseStep, ...change }).success, false)
  }
  assert.ok(stepSchema.safeParse({ ...baseStep, min: 100, max: 0 }).success)
})

test('仅草稿、驳回到发起人和撤回状态可编辑', () => {
  for (const status of ['DRAFT', 'RETURNED', 'WITHDRAWN']) assert.ok(editable(status))
  for (const status of ['SUBMITTED', 'APPROVED', 'PAYABLE', 'PAID', 'CLOSED']) assert.ok(!editable(status))
})
