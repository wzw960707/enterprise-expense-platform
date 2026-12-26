import type {Perm} from './domain'
export const pages={
  home:'工作台',documents:'我的单据',approvals:'审批中心',invoices:'我的发票',loans:'我的借款',
  review:'财务稽核',payments:'出纳付款',budgets:'预算管理',reports:'费用分析',
  organization:'组织与权限',standards:'科目与标准',templates:'单据配置',workflows:'审批流程',audit:'审计日志'
}
export type Page=keyof typeof pages
export const access:Partial<Record<Page,Perm>>={review:'REVIEW',payments:'PAY',organization:'ORG',standards:'CONFIG',templates:'CONFIG',workflows:'CONFIG',audit:'AUDIT'}
