import type {Prisma} from '@prisma/client'
import {actor,db,ensure,requirePerm,type Actor} from './db'
import {can,day,type Field,type Flow,type Kind,type Perm,type Planned} from './domain'

export const demoEnabled=()=>process.env.DEMO_MODE==='true'
const publicUser={id:true,name:true,deptId:true,centerId:true,grade:true,managerId:true,active:true,demo:true,roles:{select:{id:true,name:true,permissions:true}}} as const
export async function demos(){
  if(!demoEnabled())return []
  const ids=['staff','manager','finance','cashier','vp','admin']
  const people=await db.user.findMany({where:{active:true,demo:true},select:{id:true,name:true,email:true,roles:{select:{name:true}}}})
  return people.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id)).map(p=>({id:p.id,name:p.name,email:p.email,role:p.roles.map(r=>r.name).join(' · ')}))
}
export type Demos=Awaited<ReturnType<typeof demos>>
function scope(u:Actor):Prisma.DocumentWhereInput{
  const shared:Prisma.DocumentWhereInput[]=[
    {authorId:u.id},
    {status:{not:'DRAFT'},OR:[{tasks:{some:{userId:u.id}}},{copies:{some:{userId:u.id}}}]}
  ]
  if(can(u.roles,'REVIEW')||can(u.roles,'AUDIT'))shared.push({status:{not:'DRAFT'}})
  if(can(u.roles,'PAY'))shared.push({status:{in:['PAYABLE','PAID']}})
  return {OR:shared}
}
function budgetScope(u:Actor):Prisma.BudgetWhereInput{
  if(can(u.roles,'BUDGET')||can(u.roles,'REPORT'))return {}
  return {OR:[{deptId:u.deptId},{centerId:u.centerId}]}
}
type Wire<T>=T extends Date?string:T extends bigint?number:T extends (infer U)[]?Wire<U>[]:T extends object?{[K in keyof T]:Wire<T[K]>}:T
function wire<T>(data:T):Wire<T>{
  return JSON.parse(JSON.stringify(data,(_,value)=>typeof value==='bigint'?Number(value):value))
}
export async function workspace(userId:string){
  const u=await actor(db,userId)
  const allowed=(p:Perm)=>can(u.roles,p)
  const [people,departments,centers,subjects,roles,templates,flows,standards,budgets,documents,report,demo]=await Promise.all([
    db.user.findMany({select:{...publicUser,email:allowed('ORG')}}),
    db.department.findMany(),db.costCenter.findMany(),
    db.subject.findMany({orderBy:{code:'asc'}}),allowed('ORG')||allowed('CONFIG')?db.role.findMany():[],
    db.template.findMany(),allowed('CONFIG')?db.workflow.findMany({orderBy:{priority:'asc'}}):[],
    allowed('CONFIG')?db.standard.findMany():[],
    db.budget.findMany({where:budgetScope(u),orderBy:[{period:'desc'},{scopeKey:'asc'}]}),
    db.document.findMany({where:scope(u),orderBy:{updatedAt:'desc'},select:{
      id:true,code:true,title:true,authorId:true,deptId:true,centerId:true,status:true,kind:true,date:true,updatedAt:true,
      total:true,submittedAt:true,version:true,risks:true,outstanding:true,reserved:true,offset:true,loanId:true,priorLock:true,
      tasks:{select:{label:true,status:true,userId:true,actedAt:true}},copies:{where:{userId},select:{userId:true}},
      payment:true, invoices:{select:{id:true,number:true,seller:true,date:true,amount:true}}
    }}),
    db.line.findMany({where:{document:{kind:{in:['DAILY','TRAVEL','CORP']},status:'PAID',
      ...(allowed('REPORT')?{}:allowed('TEAM')?{deptId:u.deptId}:{authorId:userId})}},
      select:{amount:true,subjectId:true,city:true,document:{select:{code:true,authorId:true,deptId:true,centerId:true,kind:true,date:true}}}}),
    demos()
  ])
  const dto={
    userId,me:{...people.find(p=>p.id===u.id)!,email:u.email},demo,today:day(),people,departments,centers,subjects,
    roles:roles.map(r=>({...r,permissions:r.permissions as Perm[]})),templates:templates.map(t=>({...t,kind:t.kind as Kind,fields:t.fields as Field[]})),
    flows:flows as unknown as Flow[],standards,budgets,
    docs:documents.map(d=>({...d,risks:d.risks as string[],invoices:d.authorId===u.id?d.invoices:[],
      pending:d.tasks.some(t=>t.userId===userId&&t.status==='PENDING'),
      acted:d.tasks.some(t=>t.userId===userId&&t.actedAt),copied:!!d.copies.length})),
    report:report.map(({document,...line})=>({...line,...document}))
  }
  return wire(dto)
}
export type Workspace=Awaited<ReturnType<typeof workspace>>
export type Summary=Workspace['docs'][number]
export async function detail(userId:string,id:string){
  const u=await actor(db,userId)
  const doc=await db.document.findFirst({where:{id,...scope(u)},include:{
    lines:true,invoices:true,logs:{orderBy:[{createdAt:'asc'},{id:'asc'}]},tasks:{orderBy:{createdAt:'asc'}},copies:true,
    loan:{select:{code:true}},prior:{select:{code:true}},payment:true
  }})
  ensure(doc,'单据不存在或无权查看',404)
  return wire({...doc,kind:doc.kind as Kind,fields:doc.fields as Record<string,string>,fieldSnapshot:doc.fieldSnapshot as Field[],risks:doc.risks as string[],plan:doc.plan as Planned[],allocations:doc.allocations as {budgetId:string,amount:number}[]})
}
export type Detail=Awaited<ReturnType<typeof detail>>
export async function ledger(userId:string,id:string){
  const u=await actor(db,userId)
  ensure(await db.budget.findFirst({where:{id,...budgetScope(u)}}),'无权查看',403)
  ensure(can(u.roles,'REPORT')||can(u.roles,'TEAM')||can(u.roles,'BUDGET'),'无权查看流水',403)
  return wire(await db.budgetEntry.findMany({where:{budgetId:id},include:{document:{select:{code:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}]}))
}
export type Ledger=Awaited<ReturnType<typeof ledger>>
export async function logs(userId:string,q:string,page:number){
  requirePerm(await actor(db,userId),'AUDIT')
  const where:Prisma.AuditWhereInput={OR:[{actor:{name:{contains:q}}},{action:{contains:q}},{target:{contains:q}},{detail:{contains:q}}]}
  const [rows,count]=await db.$transaction([db.audit.findMany({where,orderBy:[{createdAt:'desc'},{id:'desc'}],skip:(page-1)*25,take:25}),db.audit.count({where})])
  return wire({rows,count})
}
export type Logs=Awaited<ReturnType<typeof logs>>
