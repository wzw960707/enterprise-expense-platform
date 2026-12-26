import {type Step, type Planned,can,type Flow,distinct} from './domain'
import {ensure,type Tx,type Actor} from './db'

type Context={kind:string,total:number,deptId:string,over:boolean,risk:boolean}
export function matches(s:Step,c:Context){
  return (!s.kind||s.kind===c.kind)&&(!s.dept||s.dept===c.deptId)&&c.total>=s.min&&(!s.max||c.total<=s.max)
    &&(!s.over||(s.over==='yes')===c.over)&&(!s.risk||c.risk)
}
export async function resolveFlow(tx:Tx,u:Actor,context:Context){
  const flows=await tx.workflow.findMany({where:{enabled:true},orderBy:{priority:'asc'}}) as unknown as Flow[]
  const flow=flows.find(f=>f.kinds.some(k=>k===context.kind)&&f.steps.some(s=>matches(s,context)))
  ensure(flow,'未匹配启用的审批流程，请联系管理员')
  const plan:Planned[]=[]
  for(const s of flow.steps.filter(s=>matches(s,context))){
    let ids:string[]=[]
    if(s.rule==='ROLE'){
      ids=(await tx.user.findMany({where:{active:true,roles:{some:{id:s.value}}},select:{id:true}})).map(x=>x.id)
    }else if(s.rule==='PERSON') ids=[s.value]
    else if(s.rule==='OWNER'){
      const center=await tx.costCenter.findUniqueOrThrow({where:{id:u.centerId}})
      if(center.ownerId)ids=[center.ownerId]
    }else{
      let id=u.managerId
      for(let n=1;n<(s.rule==='UP'?Number(s.value):1)&&id;n++)
        id=(await tx.user.findUniqueOrThrow({where:{id},select:{managerId:true}})).managerId
      if(id)ids=[id]
    }
    const candidates=await tx.user.findMany({where:{id:{in:distinct(ids),not:u.id},active:true},include:{roles:true}})
    const users=candidates.filter(a=>can(a.roles,'APPROVE')).map(a=>a.id)
    ensure(users.length,'节点「'+s.name+'」没有可用审批人，请检查主管和审批权限')
    plan.push({name:s.name,mode:s.mode,users})
  }
  return {name:flow.name,plan,cc:flow.cc}
}

export async function openCycle(tx:Tx,documentId:string,cycle:number,plan:Planned[],start=0){
  const data=plan.flatMap((p,step)=>step<start?[]:p.users.map(userId=>({
    documentId,userId,cycle,step,label:p.name,mode:p.mode,status:step===start?'PENDING':'WAIT'
  })))
  await tx.task.createMany({data})
}
