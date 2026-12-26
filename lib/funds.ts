import type {Budget,Document} from '@prisma/client'
import {distinct, isExpense,isPrior,periods,sum,yuan,type DocForm,cleanNumber} from './domain'
import {ensure,audit,type Tx,type Actor} from './db'

export async function checkFunds(tx:Tx,u:Actor,d:DocForm){
  const risks:string[]=[]
  const blocked:string[]=[]
  const warn=(hard:boolean,msg:string)=>(hard?blocked:risks).push(msg)
  const subjects=await tx.subject.findMany()
  const ancestors=(id:string)=>{
    const chain:string[]=[]
    while(id){
      const s=subjects.find(x=>x.id===id)
      ensure(s?.active&&!chain.includes(id),'所选科目或上级科目已停用')
      chain.push(id)
      id=s.parentId||''
    }
    return chain
  }
  const lines=d.lines.map(l=>({...l,chain:ancestors(l.subjectId)}))
  if(d.invoices.length){
    const dup=await tx.invoice.findFirst({where:{occupied:{in:d.invoices.map(i=>cleanNumber(i.number))}}})
    if(dup)blocked.push('发票 '+dup.number+' 已被其他单据使用')
  }
  if(d.loanId){
    const loan=await tx.document.findUnique({where:{id:d.loanId}})
    ensure(loan&&loan.authorId===u.id&&loan.kind==='LOAN'&&loan.status==='PAID','关联借款无效')
    if(d.offset<=0||d.offset>loan.outstanding-loan.reserved)blocked.push('借款可冲销余额不足')
  }
  const allocations:{budget:Budget,amount:number,freeze:number,label:string}[]=[]
  let over=false
  if(isExpense(d.kind)||isPrior(d.kind)){
    const prior=d.priorId?await tx.document.findUnique({where:{id:d.priorId},include:{holds:true}}):null
    if(d.priorId)ensure(prior&&isPrior(prior.kind)&&prior.authorId===u.id&&prior.status==='APPROVED'&&
      prior.deptId===u.deptId&&prior.centerId===u.centerId&&!(await tx.document.findUnique({where:{priorLock:d.priorId}})),'事前申请不可关联或已被其他单据占用')
    const standards=await tx.standard.findMany({where:{grade:{in:[u.grade,'*']}}})
    const seen=new Set<string>()
    for(const l of lines){
      const candidates=standards.filter(s=>l.chain.includes(s.subjectId)&&(s.city==='*'||s.city===l.city))
      const rank=(s:typeof candidates[number])=>4*l.chain.indexOf(s.subjectId)+Number(s.grade==='*')*2+Number(s.city==='*')
      const rule=candidates.sort((a,b)=>rank(a)-rank(b))[0]
      const label=subjects.find(s=>s.id===l.subjectId)!.name
      if(!l.city&&standards.some(s=>l.chain.includes(s.subjectId)&&s.city!=='*'))blocked.push(label+'须填写发生城市')
      if(rule&&l.amount>rule.ceiling*l.quantity)warn(rule.hard,label+'超标 · '+(l.city||'通用')+'每单位限额 '+yuan(rule.ceiling))
      const key=l.subjectId+'|'+l.city
      if(rule&&seen.has(key))risks.push(label+'存在同城多行明细，请核对数量')
      seen.add(key)
    }
    const budgets=await tx.budget.findMany({where:{period:{in:periods(d.date)},OR:[{deptId:u.deptId},{centerId:u.centerId}]},include:{subject:true,department:true,center:true}})
    for(const b of budgets){
      const amount=sum(lines,l=>!b.subjectId||l.chain.includes(b.subjectId)?l.amount:0)
      if(!amount)continue
      // Keep the original hold live until settlement so a rejected claim can be retried.
      const credit=prior?.holds.find(h=>h.budgetId===b.id)?.amount||0
      const freeze=Math.max(0,amount-credit)
      const label=[b.department?.name||b.center?.name,b.period,b.subject?.name||'综合预算'].join(' · ')
      if(b.spent+b.frozen+BigInt(freeze)>b.limit){
        over=true
        warn(b.hard,label+'超预算，可用 '+yuan(b.limit-b.spent-b.frozen))
      }
      allocations.push({budget:b,amount,freeze,label})
    }
    if(lines.some(l=>!budgets.some(b=>!b.subjectId||l.chain.includes(b.subjectId))))risks.push('部分费用未配置对应期间预算')
  }
  return {risks:distinct(risks),blocked:distinct(blocked),over,allocations}
}

export async function freezeFunds(tx:Tx,actorId:string,doc:Document,allocations:Awaited<ReturnType<typeof checkFunds>>['allocations']){
  for(const {budget:b,freeze} of allocations){
    if(!freeze)continue
    const res=await tx.budget.updateMany({where:{id:b.id,version:b.version},data:{frozen:{increment:freeze},version:{increment:1}}})
    ensure(res.count===1,'预算已更新，请重试',409)
    await tx.hold.create({data:{budgetId:b.id,documentId:doc.id,amount:freeze}})
    await tx.budgetEntry.create({data:{budgetId:b.id,documentId:doc.id,actorId,action:'冻结',deltaFrozen:freeze}})
    await audit(tx,actorId,'预算冻结',doc.code,b.period+' '+yuan(freeze),doc.id)
  }
  if(doc.loanId){
    const loan=await tx.document.findUniqueOrThrow({where:{id:doc.loanId}})
    const result=await tx.document.updateMany({where:{id:loan.id,version:loan.version,outstanding:{gte:loan.reserved+doc.offset}},data:{reserved:{increment:doc.offset},version:{increment:1}}})
    ensure(result.count,'借款余额已变动',409)
    await audit(tx,actorId,'预占借款',loan.code,doc.code+' · '+yuan(doc.offset),loan.id)
  }
}

async function release(tx:Tx,actorId:string,doc:Document){
  const holds=await tx.hold.findMany({where:{documentId:doc.id}})
  for(const h of holds){
    const budget=await tx.budget.update({where:{id:h.budgetId},data:{frozen:{decrement:h.amount},version:{increment:1}}})
    await tx.budgetEntry.create({data:{budgetId:h.budgetId,documentId:doc.id,actorId,action:'释放',deltaFrozen:-h.amount}})
    await audit(tx,actorId,'预算释放',doc.code,budget.period+' '+yuan(h.amount),doc.id)
  }
  await tx.hold.deleteMany({where:{documentId:doc.id}})
}

export async function finishFunds(tx:Tx,actorId:string,doc:Document,settle:boolean){
  await release(tx,actorId,doc)
  if(doc.loanId){
    const loan=await tx.document.update({where:{id:doc.loanId},data:{
      version:{increment:1},reserved:{decrement:doc.offset},...(settle?{outstanding:{decrement:doc.offset}}:{})
    }})
    await audit(tx,actorId,settle?'借款冲销':'释放借款',loan.code,doc.code+' · '+yuan(doc.offset),loan.id)
  }
  if(settle&&doc.priorId){
    const prior=await tx.document.update({where:{id:doc.priorId,status:'APPROVED'},data:{status:'CLOSED',version:{increment:1}}})
    await release(tx,actorId,prior)
    await audit(tx,actorId,'申请已核销',prior.code,doc.code,prior.id)
  }
  if(settle&&isExpense(doc.kind)){
    // Use the submission snapshot, including allocations fully covered by a prior request.
    for(const item of doc.allocations as {budgetId:string,amount:number}[]){
      const b=await tx.budget.update({where:{id:item.budgetId},data:{spent:{increment:item.amount},version:{increment:1}}})
      await tx.budgetEntry.create({data:{budgetId:b.id,documentId:doc.id,actorId,action:'扣减',deltaSpent:item.amount}})
      await audit(tx,actorId,'预算扣减',doc.code,b.period+' '+yuan(item.amount),doc.id)
    }
  }
}
