import {z} from 'zod'

export const kinds = ['TRIP','REQUEST','TRAVEL','DAILY','LOAN','CORP','REPAY'] as const
export type Kind = typeof kinds[number]
export const isPrior = (k:string)=>k==='TRIP'||k==='REQUEST'
export const isExpense = (k:string)=>['TRAVEL','DAILY','CORP'].includes(k)
export const isClaim = (k:string)=>['TRAVEL','DAILY'].includes(k)
export const editable = (s:string)=>['DRAFT','RETURNED','WITHDRAWN'].includes(s)
export const states:Record<string,string> = {DRAFT:'草稿',SUBMITTED:'审批中',RETURNED:'已驳回',WITHDRAWN:'已撤回',APPROVED:'已批准',PAYABLE:'待付款',PAID:'已完成',CLOSED:'已关闭'}
export const perms = {CREATE:'发起单据',APPROVE:'审批单据',REVIEW:'财务稽核',PAY:'出纳核销',REPORT:'全公司报表',TEAM:'部门报表',BUDGET:'预算编制',CONFIG:'费控配置',ORG:'组织与权限',AUDIT:'审计日志'} as const
export type Perm=keyof typeof perms
export const rules = {MANAGER:'直属主管',UP:'向上 N 级主管',ROLE:'指定角色',PERSON:'指定人员',OWNER:'成本中心负责人'}
export const fieldTypes={text:'文本', number:'数字', money:'金额', date:'日期', select:'下拉选项'}
export const short = z.string().trim().min(1,'请补全必填项').max(80)
export const cents = z.number().int('金额只支持两位小数').min(0).max(2_000_000_000,'金额不能超过 2,000 万元')
export const fieldSchema=z.object({
  key:z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,35}$/,'字段编码须以字母开头').refine(v=>!Object.hasOwn(Object.prototype,v),'请更换字段编码'),
  label:short, type:z.enum(['text','number','money','date','select']),
  required:z.boolean(), options:z.array(short).max(50)
}).refine(f=>f.type!=='select'||f.options.length>0,'下拉字段需要配置选项')
export type Field = z.infer<typeof fieldSchema>
export const stepSchema=z.object({
  name:short, rule:z.enum(['MANAGER','UP','ROLE','PERSON','OWNER']), value:z.string().max(80),
  mode:z.enum(['AND','OR']), min:cents, max:cents, dept:z.string().max(80),
  kind:z.enum(kinds).or(z.literal('')), over:z.enum(['','yes','no']), risk:z.boolean()
}).refine(s=>!s.max||s.max>=s.min,'金额条件范围错误')
  .refine(s=>s.rule!=='UP'||/^[1-9]$/.test(s.value),'主管层级须为 1–9')
export type Step=z.infer<typeof stepSchema>
export const baseStep:Step={name:'直属主管',rule:'MANAGER',value:'',mode:'OR',min:0,max:0,dept:'',kind:'',over:'',risk:false}
export type Planned={name:string,mode:Step['mode'],users:string[]}
export const workflowSchema=z.object({
  id:short.optional(),name:short,priority:z.number().int().min(1).max(9999),enabled:z.boolean(),
  kinds:z.array(z.enum(kinds)).min(1,'请选择适用单据').max(7), steps:z.array(stepSchema).min(1,'至少需要一个审批节点').max(30),
  cc:z.array(short).max(50),version:z.number().int().optional()
})
export type Flow=z.infer<typeof workflowSchema>
export const docSchema=z.object({
  id:short.optional(),version:z.number().int().optional(),kind:z.enum(kinds),
  title:z.string().trim().max(100),note:z.string().trim().max(2000),date:z.iso.date('业务日期无效'),
  fields:z.record(z.string().max(36),z.string().trim().max(500)),
  lines:z.array(z.object({subjectId:short,city:z.string().trim().max(50),quantity:z.number().int().min(1).max(9999),amount:cents,memo:z.string().trim().max(180)})).max(100),
  invoices:z.array(z.object({number:z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,32}$/,'发票号应为 4–32 位数字、字母或短横线'),seller:short,date:z.iso.date('开票日期无效'),amount:cents.positive('发票金额须大于零')})).max(100),
  loanId:short.nullable(),offset:cents, priorId:short.nullable()
})
export type DocForm = z.infer<typeof docSchema>
export const money=(n:number|bigint,places=2)=>Number(Number(n)/100).toLocaleString('zh-CN',{minimumFractionDigits:places, maximumFractionDigits:places})
export const yuan=(n:number|bigint)=>'¥'+money(n)
export const toCents=(v:string)=>/^\d+(\.\d{1,2})?$/.test(v)?Math.round(Number(v)*100):v===''?0:-1
export const day=(date=new Date())=>new Date(date.getTime()+8*3600000).toISOString().slice(0,10)
export const stamp=(date:string|Date)=>new Date(new Date(date).getTime()+8*3600000).toISOString().slice(0,16).replace('T',' ')
export const periods=(date:string)=>[date.slice(0,4),date.slice(0,4)+'-Q'+Math.ceil(+date.slice(5,7)/3),date.slice(0,7)]
export const sum=<T,>(a:T[],fn:(x:T)=>number)=>a.reduce((acc,t)=>acc+fn(t),0)
export const distinct=<T,>(a:T[])=>Array.from(new Set(a))
export const totalOf=(a:{amount:number}[])=>sum(a,x=>x.amount)
export const cleanNumber=(n:string)=>n.toUpperCase().replaceAll('-','')
export function checkForm(d:DocForm,fields:Field[],requireInvoice:boolean){
  if(!d.title.trim()) return '请填写单据标题'
  if(!d.lines.length||d.lines.some(l=>!l.subjectId||l.amount<=0||l.quantity<1))return '请补全费用科目、数量及金额'
  const total=totalOf(d.lines)
  if(!cents.safeParse(total).success)return '单据总额超出范围'
  for(const f of fields){
    const v=d.fields[f.key]?.trim()
    if(!v){if(f.required)return '请填写'+f.label;continue}
    if((f.type==='money'&&!cents.safeParse(toCents(v)).success)||(f.type==='number'&&(!/^-?\d+(\.\d+)?$/.test(v)||!Number.isFinite(+v)))||
      (f.type==='select'&&!f.options.includes(v))||(f.type==='date'&&!z.iso.date().safeParse(v).success))return f.label+'填写有误'
  }
  if(d.fields.start&&d.fields.end&&d.fields.start>d.fields.end)return '结束日期不能早于开始日期'
  if(requireInvoice&&totalOf(d.invoices)<total)return '发票合计不能低于单据金额'
  if(d.invoices.some(i=>i.date>day()||cleanNumber(i.number).length<4))return '请检查发票号码或开票日期'
  if(distinct(d.invoices.map(i=>cleanNumber(i.number))).length!==d.invoices.length)return '发票号码重复'
  if(d.kind==='REPAY'&&(!d.loanId||d.offset!==total))return '还款须关联借款，冲销金额须等于还款金额'
  if(d.offset>total||!!d.loanId!==!!d.offset||d.loanId&&d.kind!=='REPAY'&&!isClaim(d.kind))return '借款关联或冲销金额有误'
  if(d.priorId&&!isExpense(d.kind))return '该类单据不支持关联事前申请'
}
export function can(roles:{permissions:unknown}[],p:Perm){
  return roles.some(r=>Array.isArray(r.permissions)&&r.permissions.includes(p))
}
