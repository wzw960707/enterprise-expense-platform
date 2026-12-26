import {z} from 'zod'
import bcrypt from 'bcryptjs'
import {actor,db,ensure,audit,requirePerm,type Tx,type Actor} from './db'
import {short,cents,can,distinct,kinds,fieldSchema,workflowSchema,perms,yuan,type Perm} from './domain'
const subjectId=short
const named={id:short.optional(),name:short}
const tree={...named,parentId:short.nullable()}
const actions={
  department:'部门',center:'成本中心',role:'角色',user:'员工',subject:'费用科目',budget:'预算',standard:'费用标准',template:'单据模板',workflow:'审批流'
}
const schema=z.discriminatedUnion('entity',[
  z.object({entity:z.literal('department'),...tree}),
  z.object({entity:z.literal('center'),...named,code:short,deptId:short,ownerId:short.nullable()}),
  z.object({entity:z.literal('role'),...named,permissions:z.array(z.enum(Object.keys(perms) as Perm[])).max(10)}),
  z.object({entity:z.literal('user'),...named,email:z.email('邮箱格式不正确').max(150).toLowerCase(),grade:short,centerId:short,managerId:short.nullable(),
    active:z.boolean(),roles:z.array(short).min(1,'请选择角色'),password:z.string().max(64).optional()}),
  z.object({entity:z.literal('subject'),...tree,code:short,active:z.boolean()}),
  z.object({entity:z.literal('standard'),id:short.optional(),subjectId,grade:short,city:short,hard:z.boolean(),ceiling:cents.positive()}),
  z.object({entity:z.literal('template'),kind:z.enum(kinds),name:short,enabled:z.boolean(),requireInvoice:z.boolean(),
    pattern:z.string().regex(/^[A-Z0-9-]{1,12}(\{YYYY(MM(DD)?)?\})?-?\{SEQ\}$/,'示例格式 BX{YYYYMMDD}-{SEQ}'),fields:z.array(fieldSchema).max(40),version:z.number().int()}),
  z.object({entity:z.literal('workflow'),flow:workflowSchema}),
  z.object({entity:z.literal('budget'),id:short.optional(),deptId:short.nullable(),centerId:short.nullable(),subjectId:short.nullable(),
    period:z.string().regex(/^20\d\d(-(Q[1-4]|0[1-9]|1[012]))?$/,'预算期间格式应为 2026、2026-Q1 或 2026-01'),
    limit:z.number().int().positive().max(100_000_000_000_000),hard:z.boolean(),version:z.number().int().optional(),note:short})
])

export type ConfigAction = z.infer<typeof schema> & {op:'config'}

export function assertTree(id:string|undefined,parentId:string|null,all:{id:string,parentId:string|null}[]){
  const seen=new Set([id])
  while(parentId){
    ensure(!seen.has(parentId),'层级存在循环引用')
    seen.add(parentId)
    const p=all.find(x=>x.id===parentId)
    ensure(p,'上级不存在')
    parentId=p.parentId
  }
}
async function protectRouting(tx:Tx){
  const users=await tx.user.findMany({where:{OR:[{active:true},{tasks:{some:{status:{in:['WAIT','PENDING']}}}}]},include:{roles:true,tasks:{where:{status:{in:['WAIT','PENDING']}},take:1}}})
  ensure(users.some(u=>u.active&&can(u.roles,'ORG')),'必须保留组织权限管理员')
  for(const u of users)ensure(!u.tasks.length||(u.active&&can(u.roles,'APPROVE')),u.name+'仍有在途审批，不能停用或移除审批权限')
}
async function mutate(tx:Tx,u:Actor,a:z.infer<typeof schema>,hash?:string){
  const record=async(id:string,data:object|undefined=undefined)=>{
    const label=actions[a.entity]
    await audit(tx,u.id,'配置'+label,id,JSON.stringify(data||a,(key,value)=>key==='password'?undefined:value))
    return {id}
  }
  if(a.entity==='budget'){
    requirePerm(u,'BUDGET')
    const {id,centerId,deptId,period,subjectId,hard,note,limit,version}=a
    ensure(!!deptId!==!!centerId,'请选择部门或成本中心')
    const scopeKey=[deptId?'D':'C',deptId||centerId,subjectId||'*',period].join(':')
    const old=id?await tx.budget.findUnique({where:{id}}):null
    if(id)ensure(old&&old.scopeKey===scopeKey&&version===old.version,'预算已更新或核算范围有变，请刷新',409)
    if(old&&hard)ensure(old.spent+old.frozen<=BigInt(limit),'刚性预算不可低于已用和冻结之和')
    const b=old?await tx.budget.update({where:{id:old.id,version},data:{limit,hard,version:{increment:1}}}):
      await tx.budget.create({data:{centerId,deptId,period,subjectId,hard,limit,scopeKey}})
    const deltaLimit=b.limit-(old?.limit||0n)
    const action=old?'调整':'编制'
    await tx.budgetEntry.create({data:{actorId:u.id,budgetId:b.id,action,deltaLimit,note}})
    await audit(tx,u.id,'预算'+action,scopeKey,yuan(old?.limit||0n)+' → '+yuan(limit)+(hard?' 刚性':' 柔性')+' · '+note)
    return {id:b.id}
  }
  if(['department','center','user','role'].includes(a.entity))requirePerm(u,'ORG')
  else requirePerm(u,'CONFIG')
  if(a.entity==='department'){
    const {id,name,parentId}=a
    assertTree(id,parentId,await tx.department.findMany())
    return record((id?await tx.department.update({where:{id},data:{name,parentId}}):await tx.department.create({data:{name,parentId}})).id)
  }
  if(a.entity==='center'){
    const {id,code,name,ownerId,deptId}=a
    if(id&&await tx.user.count({where:{centerId:id,deptId:{not:deptId}}}))ensure(false,'请先移出该中心的员工，再修改所属部门')
    const data={name,code,ownerId,deptId}
    return record((id?await tx.costCenter.update({where:{id},data}):await tx.costCenter.create({data})).id)
  }
  if(a.entity==='user'){
    const {id,name,email,grade,active,centerId,roles,managerId}=a
    const center=await tx.costCenter.findUniqueOrThrow({where:{id:centerId}})
    assertTree(id,managerId,(await tx.user.findMany({select:{id:true,managerId:true}})).map(t=>({id:t.id,parentId:t.managerId})))
    const data={name,email,grade,active,centerId,deptId:center.deptId,managerId}
    const roleIds=distinct(roles).map(id=>({id}))
    ensure(id||hash,'新员工需要设置密码')
    const result=id?await tx.user.update({where:{id},data:{...data,hash,roles:{set:roleIds}}}):
      await tx.user.create({data:{...data,hash:hash!,roles:{connect:roleIds}}})
    if(id&&(hash||!active))await tx.session.deleteMany({where:{userId:id}})
    await protectRouting(tx)
    return record(result.id,{...data,roles,passwordChanged:!!hash})
  }
  if(a.entity==='role'){
    const {id,name,permissions}=a
    const data={name,permissions:distinct(permissions)}
    const result=id?await tx.role.update({where:{id},data}):await tx.role.create({data})
    await protectRouting(tx)
    return record(result.id)
  }
  if(a.entity==='subject'){
    const {id,name,parentId,active,code}=a
    assertTree(id,parentId,await tx.subject.findMany())
    const data={name,parentId,active,code}
    return record((id?await tx.subject.update({where:{id},data}):await tx.subject.create({data})).id)
  }
  if(a.entity==='standard'){
    const {id,subjectId,grade,city,ceiling,hard}=a
    const data={subjectId,grade,city,ceiling,hard}
    return record((id?await tx.standard.update({where:{id},data}):await tx.standard.create({data})).id)
  }
  if(a.entity==='template'){
    const {kind,name,enabled,requireInvoice,pattern,fields,version}=a
    ensure(distinct(fields.map(f=>f.key)).length===fields.length,'字段编码重复')
    ensure(!await tx.template.findFirst({where:{pattern,kind:{not:kind}}}),'编码规则与其他模板重复')
    await tx.template.update({where:{kind,version},data:{name,enabled,requireInvoice,pattern,fields,version:{increment:1}}})
    return record(kind)
  }
  const {id,version,...data}=a.flow
  const users=await tx.user.findMany({where:{active:true},include:{roles:true}})
  ensure(data.cc.every(uid=>users.some(x=>x.id===uid)),'抄送人不可用')
  for(const s of data.steps){
    if(s.rule==='PERSON')ensure(users.some(p=>p.id===s.value&&can(p.roles,'APPROVE')),'指定人员无审批权限')
    if(s.rule==='ROLE')ensure(users.some(p=>p.roles.some(r=>r.id===s.value)&&can(p.roles,'APPROVE')),'此角色没有可用的审批人')
    if(s.dept)ensure(await tx.department.findUnique({where:{id:s.dept}}),'条件部门不存在')
    if(s.kind)ensure(data.kinds.includes(s.kind),'节点的单据类型须在流程适用范围内')
  }
  if(id)ensure(version!==undefined,'缺少版本号')
  return record((id?await tx.workflow.update({where:{id,version},data:{...data,version:{increment:1}}}):await tx.workflow.create({data})).id)
}
export async function configure(userId:string,input:unknown){
  const a=schema.parse(input)
  let hash:string|undefined
  if(a.entity==='user'&&a.password){
    requirePerm(await actor(db,userId),'ORG')
    ensure(a.password.length>=10&&Buffer.byteLength(a.password)<=72,'密码至少 10 个字符，最长 72 字节')
    hash=await bcrypt.hash(a.password,12)
  }
  return db.$transaction(async tx=>mutate(tx,await actor(tx,userId),a,hash))
}
