import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {actor,audit,db,ensure,requirePerm,type Tx,type Actor} from './db'
import {checkFunds,finishFunds,freezeFunds} from './funds'
import {can,cents,checkForm,cleanNumber,day,docSchema,editable,isPrior,short,totalOf,yuan,type DocForm,type Field,type Planned} from './domain'
import {openCycle,resolveFlow} from './workflow'

const versioned={id:short,version:z.number().int().nonnegative()}
export const actionSchema=z.discriminatedUnion('op',[
  z.object({op:z.enum(['draft','submit','preview']),form:docSchema}),
  z.object({op:z.enum(['withdraw','close']),...versioned}),
  z.object({op:z.enum(['pass','return','transfer','add']),...versioned,comment:z.string().trim().max(500),target:short.optional(),back:z.number().int().min(0).optional()}),
  z.object({op:z.literal('pay'),...versioned,reference:z.string().trim().toUpperCase().regex(/^[A-Z0-9_\-]{4,64}$/,'请填写 4–64 位银行交易参考号')})
])
export type Action=z.infer<typeof actionSchema>
async function nextCode(tx:Tx,pattern:string){
  const ymd=day().replaceAll('-','')
  const raw=pattern.replace('{YYYYMMDD}',ymd).replace('{YYYYMM}',ymd.slice(0,6)).replace('{YYYY}',ymd.slice(0,4))
  const {value}=await tx.sequence.upsert({where:{key:raw},create:{key:raw,value:1},update:{value:{increment:1}}})
  return raw.replace('{SEQ}',String(value).padStart(5,'0'))
}

async function save(tx:Tx,u:Actor,d:DocForm,op:'draft'|'preview'|'submit'){
  requirePerm(u,'CREATE')
  const t=await tx.template.findUnique({where:{kind:d.kind}})
  ensure(t?.enabled,'单据模板未启用')
  const old=d.id?await tx.document.findUnique({where:{id:d.id}}):null
  if(d.id){
    ensure(old&&old.authorId===u.id&&old.kind===d.kind,'无权修改此单据',403)
    ensure(editable(old.status)&&old.version===d.version,'单据已更新，请刷新后重试',409)
  }
  const fields=t.fields as Field[]
  const total=cents.parse(totalOf(d.lines))
  const attrs=Object.fromEntries(fields.map(f=>[f.key,d.fields[f.key]||'']))
  const submit=op==='submit'
  const data={
    kind:d.kind,deptId:u.deptId,centerId:u.centerId,authorId:u.id,title:d.title||'未命名草稿',note:d.note,
    date:d.date,fields:attrs,fieldSnapshot:fields,total,loanId:d.loanId,offset:d.offset,priorId:d.priorId,
    status:submit?'SUBMITTED':'DRAFT',step:0,cycle:(old?.cycle||0)+Number(submit),version:(old?.version??-1)+1,
    submittedAt:submit?new Date():null,priorLock:submit?d.priorId:null
  }
  if(!submit&&op==='draft'){
    if(d.loanId||d.priorId){
      const links=[d.loanId,d.priorId].filter((v):v is string=>!!v)
      ensure(await tx.document.count({where:{id:{in:links},authorId:u.id}})===links.length,'关联单据无效')
    }
  }
  const funds=op!=='draft'?await checkFunds(tx,u,d):null
  const issue=checkForm({...d,fields:attrs},fields,t.requireInvoice)
  if(op==='preview'){
    const {risks,blocked,over}=funds!
    const route=issue||blocked.length?null:await resolveFlow(tx,u,{kind:d.kind,total,deptId:u.deptId,over,risk:!!risks.length})
    return {risks,blocked,issue,route,
      budgets:funds!.allocations.map(a=>({name:a.label,freeze:a.freeze,available:Number(a.budget.limit-a.budget.spent-a.budget.frozen)}))}
  }
  if(submit){
    ensure(!issue,issue||'校验失败')
    ensure(!funds!.blocked.length,funds!.blocked.join('，'))
  }
  const flow=submit?await resolveFlow(tx,u,{kind:d.kind,total,deptId:u.deptId,over:funds!.over,risk:!!funds!.risks.length}):null
  const payload={...data,risks:funds?.risks||[],plan:flow?.plan||[],workflow:flow?.name||null,
    allocations:funds?.allocations.map(a=>({budgetId:a.budget.id,amount:a.amount}))||[]}
  const doc=old?await tx.document.update({where:{id:old.id,version:old.version},data:payload}):
    await tx.document.create({data:{...payload,code:await nextCode(tx,t.pattern)}})
  if(old){
    await tx.line.deleteMany({where:{documentId:doc.id}})
    await tx.invoice.deleteMany({where:{documentId:doc.id}})
  }
  await tx.line.createMany({data:d.lines.map(l=>({...l,documentId:doc.id}))})
  await tx.invoice.createMany({data:d.invoices.map(i=>({...i,documentId:doc.id,occupied:submit?cleanNumber(i.number):null}))})
  await audit(tx,u.id,submit?'提交单据':'保存草稿',doc.code,doc.title+' · '+yuan(total),doc.id)
  if(flow&&funds){
    await freezeFunds(tx,u.id,doc,funds.allocations)
    await openCycle(tx,doc.id,doc.cycle,flow.plan)
    await tx.copy.deleteMany({where:{documentId:doc.id}})
    for(const userId of new Set(flow.cc))await tx.copy.create({data:{documentId:doc.id,userId}})
  }
  return {id:doc.id}
}

export type Preview = Extract<Awaited<ReturnType<typeof save>>, {budgets:unknown[]}>

export async function processAction(tx:Tx,u:Actor,a:Action){
  if('form' in a)return save(tx,u,a.form,a.op)
  const doc=await tx.document.findUnique({where:{id:a.id}})
  ensure(doc,'找不到单据',404)
  ensure(doc.version===a.version,'单据已更新，请刷新后重试',409)
  const id=doc.id
  const log=(action:string,detail:string)=>audit(tx,u.id,action,doc.code,detail,id)
  const where={id,version:a.version,status:doc.status}
  const bump={version:{increment:1}}
  async function cancelTasks(){
    await tx.task.updateMany({where:{documentId:id,status:{in:['PENDING','WAIT']}},data:{status:'CANCELLED'}})
  }
  async function release(status:string){
    await cancelTasks()
    await finishFunds(tx,u.id,doc!,false)
    await tx.invoice.updateMany({where:{documentId:id},data:{occupied:null}})
    await tx.document.update({where,data:{...bump,status,priorLock:null}})
  }
  if(a.op==='withdraw'||a.op==='close'){
    ensure(doc.authorId===u.id,'仅发起人可以操作',403)
    if(a.op==='withdraw'){
      ensure(doc.status==='SUBMITTED','只有审批中的单据可以撤回')
      await release('WITHDRAWN')
      await log('撤回单据','已退回发起人')
    }else{
      ensure(isPrior(doc.kind)&&doc.status==='APPROVED'&&!(await tx.document.findUnique({where:{priorLock:id}})),'该申请不可关闭或正在报销')
      await release('CLOSED')
      await log('关闭申请','未使用的申请已关闭')
    }
    return {id}
  }
  if(a.op==='pay'){
    requirePerm(u,'PAY')
    ensure(doc.status==='PAYABLE'&&!isPrior(doc.kind),'单据不在待核销队列')
    ensure(doc.authorId!==u.id,'不可核销本人单据',403)
    const direction=doc.kind==='REPAY'?'IN':'OUT'
    const amount=direction==='IN'?doc.total:doc.total-doc.offset
    const serial='TX'+day().replaceAll('-','')+randomUUID().slice(0,8).toUpperCase()
    ensure(!await tx.payment.findUnique({where:{reference:a.reference}}),'交易参考号已使用',409)
    await tx.payment.create({data:{documentId:id,amount,direction,serial,reference:a.reference,cashierId:u.id,offset:doc.offset}})
    await finishFunds(tx,u.id,doc,true)
    await tx.document.update({where,data:{...bump,status:'PAID',outstanding:doc.kind==='LOAN'?doc.total:0}})
    await log(direction==='IN'?'还款入账':'付款核销',serial+' · '+yuan(amount)+(doc.offset?' · 冲销 '+yuan(doc.offset):''))
    return {id}
  }
  requirePerm(u,'APPROVE')
  ensure(doc.status==='SUBMITTED'&&doc.authorId!==u.id&&'comment' in a,'非可审批状态',403)
  const pending={documentId:id,cycle:doc.cycle,step:doc.step,status:'PENDING'}
  const task=await tx.task.findFirst({where:{...pending,userId:u.id}})
  ensure(task,'无待处理的审批任务',403)
  const plan=doc.plan as Planned[]
  const decision={comment:a.comment,actedAt:new Date()}
  if(a.op==='transfer'||a.op==='add'){
    ensure(a.target&&a.target!==doc.authorId&&a.target!==u.id,'请选择其他审批人')
    const person=await actor(tx,a.target)
    ensure(can(person.roles,'APPROVE'),'目标用户无审批权限')
    ensure(!await tx.task.count({where:{...pending,userId:a.target,status:{in:['PENDING','APPROVED']}}}),'该人员已参与当前节点')
    const extra=a.op==='add'
    if(!extra)await tx.task.update({where:{id:task.id},data:{...decision,status:'TRANSFERRED'}})
    await tx.task.create({data:{...pending,label:task.label,userId:a.target,mode:task.mode,extra:extra||task.extra}})
    await tx.document.update({where,data:bump})
    await log(extra?'加签':'转签',task.label+' → '+person.name+' '+a.comment)
  }else if(a.op==='return'){
    ensure(a.comment,'请填写驳回原因')
    await tx.task.update({where:{id:task.id},data:{...decision,status:'REJECTED'}})
    if(a.back!==undefined){
      ensure(a.back<doc.step,'仅能退回之前的节点')
      await cancelTasks()
      await openCycle(tx,id,doc.cycle+1,plan,a.back)
      await tx.document.update({where,data:{...bump,step:a.back,cycle:{increment:1}}})
    }else await release('RETURNED')
    await log('驳回',task.label+' → '+(a.back===undefined?'发起人':plan[a.back].name)+' · '+a.comment)
  }else{
    await tx.task.update({where:{id:task.id},data:{...decision,status:'APPROVED'}})
    // Additional signers are mandatory even when the original step uses OR.
    if(!task.extra&&task.mode==='OR')await tx.task.updateMany({where:{...pending,extra:false},data:{status:'SKIPPED'}})
    await log('审批通过',task.label+(a.comment?' · '+a.comment:''))
    if(await tx.task.count({where:pending}))await tx.document.update({where,data:bump})
    else{
      const step=doc.step+1
      if(step<plan.length){
        await tx.task.updateMany({where:{...pending,step,status:'WAIT'},data:{status:'PENDING'}})
        await tx.document.update({where,data:{...bump,step}})
      }else{
        const status=isPrior(doc.kind)?'APPROVED':'PAYABLE'
        await tx.document.update({where,data:{...bump,status}})
        await log('审批完成',isPrior(doc.kind)?'申请生效':'进入出纳核销队列')
      }
    }
  }
  return {id}
}

export async function runAction(userId:string,input:unknown){
  const a=actionSchema.parse(input)
  return db.$transaction(async tx=>processAction(tx,await actor(tx,userId),a))
}
