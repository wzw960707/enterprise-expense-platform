import { day, type DocForm, type Kind } from '../lib/domain'

let sequence = 0

// All monetary values, including the line total, are in cents.
export function form(kind: Kind = 'DAILY', amount = 12345, subjectId = 'other'): DocForm {
  const date = day()
  const trip = { city: '上海', start: date, end: date }
  const fields: Record<Kind, DocForm['fields']> = {
    TRIP: trip, TRAVEL: trip,
    REQUEST: { project: '年会', use: '内部运营' },
    DAILY: { project: '年会' },
    LOAN: { due: date, purpose: '场地订金' },
    REPAY: { method: '银行转账', receipt: 'RC-0001' },
    CORP: { payee: '会展公司', bank: '开户行', account: '123456' },
  }
  return {
    kind, date, title: '年会场地费用', note: '', fields: fields[kind],
    lines: [{ subjectId, amount, quantity: 1, city: '上海', memo: '' }],
    invoices: kind === 'DAILY' || kind === 'TRAVEL'
      ? [{ number: 'INV-' + ++sequence, seller: '会展公司', date, amount }]
      : [],
    loanId: null, priorId: null, offset: 0,
  }
}
