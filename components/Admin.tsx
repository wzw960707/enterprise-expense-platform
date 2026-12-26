'use client'
import {useEffect,useState} from 'react'
import {ChevronDown,ChevronRight,FolderTree,Plus} from 'lucide-react'
import {perms,stamp,toCents,yuan,type Perm} from '@/lib/domain'
import type {Logs} from '@/lib/queries'
import {Avatar,ConfigDialog,FieldBox,Filter,FormField,GridTable,Heading,Loading,Modal,MoneyInput,Pager,Select,Tabs,Toggle,decimal,useApp,useResource} from './ui'
import {Templates,Workflows} from './Designers'

const entities={department:'部门',center:'成本中心',user:'员工',role:'角色',subject:'费用科目',standard:'费用标准'}
type Entity=keyof typeof entities
const title=(entity:Entity,id?:string)=>(id?'编辑':'新增')+entities[entity]
type EditProps={id?:string,close:()=>void}
function TreeForm({entity,id,close}:{entity:'department'|'subject'}&EditProps){
  const {w}=useApp()
  const isDept=entity==='department'
  const all=isDept?w.departments:w.subjects
  const item=all.find(x=>x.id===id)
  const subject=w.subjects.find(x=>x.id===id)
  const [name,setName]=useState(item?.name||''),[code,setCode]=useState(subject?.code||'')
  const [parent,setParent]=useState(item?.parentId||''),[active,setActive]=useState(subject?.active??true)
  return <ConfigDialog title={title(entity,id)} close={close} build={()=>isDept?
    {op:'config',entity:'department',id,name,parentId:parent||null}:{op:'config',entity:'subject',id,name,parentId:parent||null,code,active}}>
    <FormField label={entities[entity]+'名称'} value={name} set={setName}/>
    {!isDept&&<FormField label="科目编码" value={code} set={setCode}/>}
    <FieldBox label={'上级'+entities[entity]}><Select empty="无上级" value={parent} set={setParent} values={all.filter(v=>v.id!==id).map(v=>[v.id,v.name])}/></FieldBox>
    {!isDept&&<Toggle label="启用科目" on={active} set={setActive}/>}
  </ConfigDialog>
}
function CenterForm({id,close}:EditProps){
  const {w,dept}=useApp()
  const item=w.centers.find(c=>c.id===id)
  const [name,setName]=useState(item?.name||''),[code,setCode]=useState(item?.code||'')
  const [deptId,setDept]=useState(item?.deptId||w.me.deptId),[owner,setOwner]=useState(item?.ownerId||'')
  return <ConfigDialog title={title('center',id)} close={close} build={()=>({op:'config',entity:'center',id,name,code,deptId,ownerId:owner||null})}>
    <div className="form-grid">
      <FormField label="成本中心名称" value={name} set={setName}/>
      <FormField label="中心编码" value={code} set={setCode}/>
      <FieldBox label="所属部门" required><Select value={deptId} set={setDept} values={w.departments.map(d=>[d.id,d.name])}/></FieldBox>
      <FieldBox label="负责人"><Select empty="暂不指定" value={owner} set={setOwner} values={w.people.filter(p=>p.active||p.id===owner).map(p=>[p.id,p.name+' · '+dept(p.deptId)])}/></FieldBox>
    </div>
    <small>审批流按成本中心负责人派单时，负责人须有审批权限。</small>
  </ConfigDialog>
}
function RoleForm({id,close}:EditProps){
  const {w}=useApp()
  const item=w.roles.find(r=>r.id===id)
  const [name,setName]=useState(item?.name||''),[permissions,set]=useState<Perm[]>(item?.permissions||[])
  return <ConfigDialog title={title('role',id)} close={close} build={()=>({op:'config',entity:'role',id,name,permissions})}>
    <FormField label="角色名称" value={name} set={setName}/>
    <h3>功能权限</h3>
    <div className="form-grid">{(Object.keys(perms) as Perm[]).map(p=>
      <Toggle key={p} label={perms[p]} on={permissions.includes(p)} set={on=>set(on?[...permissions,p]:permissions.filter(x=>x!==p))}/>)}
    </div>
    <small>员工拥有多个角色时，权限合并生效。审批节点处理人需要审批单据权限。</small>
  </ConfigDialog>
}
function UserForm({id,close}:EditProps){
  const {w,dept}=useApp()
  const item=w.people.find(p=>p.id===id)
  const [name,setName]=useState(item?.name||''),[email,setEmail]=useState(item?.email||'')
  const [grade,setGrade]=useState(item?.grade||''),[password,setPassword]=useState('')
  const [centerId,setCenter]=useState(item?.centerId||w.me.centerId),[manager,setManager]=useState(item?.managerId||'')
  const [roles,setRoles]=useState(item?.roles.map(r=>r.id)||[]),[active,setActive]=useState(item?.active??true)
  return <ConfigDialog title={title('user',id)} close={close} build={()=>({
    op:'config',entity:'user',id,name,email,grade,centerId,managerId:manager||null,roles,active,password:password||undefined
  })}>
    <div className="form-grid">
      <FormField label="员工姓名" value={name} set={setName}/>
      <FormField label="工作邮箱" value={email} set={setEmail} type="email" maxLength={150}/>
      <FormField label="职级" value={grade} set={setGrade} placeholder="例如 P5"/>
      <FormField label={id?'重置密码':'初始密码'} type="password" maxLength={64} required={!id} placeholder={id?'留空保持原密码':'至少 10 个字符'} value={password} set={setPassword}/>
      <FieldBox label="部门 / 成本中心" required><Select value={centerId} set={setCenter} values={w.centers.map(c=>[c.id,dept(c.deptId)+' / '+c.name])}/></FieldBox>
      <FieldBox label="直属主管"><Select value={manager} set={setManager} empty="无直属主管" values={w.people.filter(p=>(p.active||p.id===manager)&&p.id!==id).map(p=>[p.id,p.name+' · '+dept(p.deptId)])}/></FieldBox>
    </div>
    <h3>分配角色</h3>
    <div className="form-grid">{w.roles.map(r=><Toggle key={r.id} label={r.name} on={roles.includes(r.id)} set={on=>setRoles(on?[...roles,r.id]:roles.filter(v=>v!==r.id))}/>)}</div>
    <Toggle label="启用账号" on={active} set={setActive}/>
    <small>所属部门跟随成本中心。停用账号或重置密码会结束该员工的登录会话。</small>
  </ConfigDialog>
}
function StandardForm({id,close}:EditProps){
  const {w}=useApp()
  const item=w.standards.find(s=>s.id===id)
  const [subjectId,setSubject]=useState(item?.subjectId||''),[grade,setGrade]=useState(item?.grade||'*')
  const [city,setCity]=useState(item?.city||'*'),[limit,setLimit]=useState(item?decimal(item.ceiling):'')
  const [hard,setHard]=useState(item?.hard??false)
  return <ConfigDialog title={title('standard',id)} close={close} build={()=>({
    op:'config',entity:'standard',id,subjectId,grade,city,ceiling:toCents(limit),hard
  })}>
    <div className="form-grid">
      <FieldBox label="费用科目" required><Select value={subjectId} set={setSubject} empty="请选择科目" values={w.subjects.map(s=>[s.id,s.code+' '+s.name])}/></FieldBox>
      <FieldBox label="单位限额（元）" required><MoneyInput value={limit} set={setLimit} required/></FieldBox>
      <FormField label="适用职级" value={grade} set={setGrade}/>
      <FormField label="发生城市" value={city} set={setCity}/>
      <FieldBox label="超标处理" full><Select value={hard?'hard':'soft'} set={v=>setHard(v==='hard')} values={[['soft','柔性预警，可提交'],['hard','刚性拦截，禁止提交']]}/></FieldBox>
    </div>
    <small>职级或城市填写 * 表示通用。先匹配本级科目，再查上级。同级优先匹配职级，再匹配城市。</small>
  </ConfigDialog>
}
function Status({active}:{active:boolean}){
  return <span className={'badge '+(active?'green':'')}>{active?'启用':'停用'}</span>
}
function TreeTable({entity,q,edit}:{entity:'department'|'subject',q:string,edit:(id:string)=>void}){
  const {w}=useApp()
  const [folded,setFolded]=useState<string[]>([])
  const isDept=entity==='department'
  const items=isDept?w.departments:w.subjects
  type Node={id:string,name:string,depth:number,hasChildren:boolean}
  function visit(parentId:string|null,depth=0):Node[]{
    return items.filter(p=>p.parentId===parentId).flatMap(p=>{
      const hasChildren=items.some(c=>c.parentId===p.id)
      const matches=(p.name+' '+('code' in p?p.code:'')).toLowerCase().includes(q)
      const children=hasChildren&&(q||!folded.includes(p.id))?visit(p.id,depth+1):[]
      if(!matches&&!children.length)return []
      return [{...p,depth,hasChildren},...children]
    })
  }
  return <GridTable items={visit(null)} limit={Math.max(items.length,1)} head={isDept?['部门树','成本中心','直属员工','操作']:['科目层级','编码','状态','操作']} row={p=>{
    const s=w.subjects.find(s=>s.id===p.id)
    const foldedRow=folded.includes(p.id)
    return <><td><div className="tree-name" style={{paddingLeft:20*p.depth}}>
      {p.hasChildren?<button className="icon" disabled={!!q} aria-label={(foldedRow?'展开':'收起')+p.name}
        onClick={()=>setFolded(foldedRow?folded.filter(id=>id!==p.id):[...folded,p.id])}>
        {foldedRow&&!q?<ChevronRight size={15}/>:<ChevronDown size={15}/>}</button>:<span/>}
      <FolderTree size={16}/><b>{p.name}</b></div></td>
      {isDept?<><td>{w.centers.filter(c=>c.deptId===p.id).map(c=>c.name).join('、')||'—'}</td><td>{w.people.filter(u=>u.deptId===p.id).length}</td></>:
        <><td>{s?.code}</td><td><Status active={!!s?.active}/></td></>}
      <td><button className="text-link" onClick={()=>edit(p.id)}>编辑</button></td></>
  }}/>
}
function Registry({organization}:{organization:boolean}){
  const {w,name,dept,subject}=useApp()
  const [entity,select]=useState<Entity>(organization?'department':'subject')
  const [editing,edit]=useState<string>()
  const [query,search]=useState('')
  const tabs:Entity[]=organization?['department','center','user','role']:['subject','standard']
  const q=query.trim().toLowerCase()
  const matches=(...values:(string|undefined)[])=>values.join(' ').toLowerCase().includes(q)
  const props={id:editing||undefined,close:()=>edit(undefined)}
  const control=(id:string)=><td><button className="text-link" onClick={()=>edit(id)}>编辑</button></td>
  return <div className="stack">
    <Heading title={organization?'组织与权限':'科目与标准'} sub={organization?'维护部门、成本中心和上下级关系，按角色分配员工权限。':'按层级管理科目，为不同城市和职级设置每单位费用限额。'}>
      <button className="btn primary" onClick={()=>edit('')}><Plus size={16}/>{title(entity)}</button>
    </Heading>
    <section className="panel">
      <div className="panel-title"><Tabs value={entity} set={v=>{select(v as Entity);search('')}} tabs={tabs.map(k=>[k,k==='role'?'角色权限':entities[k]])}/></div>
      <div className="toolbar"><Filter value={query} set={search} placeholder={'搜索'+entities[entity]}/></div>
      {entity==='department'||entity==='subject'?<TreeTable entity={entity} q={q} edit={edit}/>:
        entity==='center'?<GridTable items={w.centers.filter(c=>matches(c.code,c.name,dept(c.deptId),name(c.ownerId||'')))} head={['编码','成本中心','部门','负责人','员工数','操作']} row={c=><>
          <td>{c.code}</td><td>{c.name}</td><td>{dept(c.deptId)}</td><td>{name(c.ownerId||'')}</td><td>{w.people.filter(u=>u.centerId===c.id).length}</td>{control(c.id)}
        </>}/>:
        entity==='user'?<GridTable items={w.people.filter(p=>matches(p.name,p.email,p.grade,dept(p.deptId),...p.roles.map(r=>r.name)))} head={['员工','部门 / 成本中心','职级','直属主管','角色','状态','操作']} row={p=><>
          <td><div className="row"><Avatar id={p.id}/><div>{p.name}<small>{p.email}</small></div></div></td>
          <td>{dept(p.deptId)}<small>{w.centers.find(c=>c.id===p.centerId)?.name}</small></td><td>{p.grade}</td><td>{name(p.managerId||'')}</td>
          <td>{p.roles.map(r=>r.name).join('、')}</td><td><Status active={p.active}/></td>{control(p.id)}
        </>}/>:
        entity==='role'?<GridTable items={w.roles.filter(r=>matches(r.name,...r.permissions.map(p=>perms[p])))} head={['角色名称','员工数','功能权限','操作']} row={r=><>
          <td>{r.name}</td><td>{w.people.filter(u=>u.roles.some(role=>role.id===r.id)).length}</td>
          <td><div className="row wrap">{r.permissions.map(p=><span key={p} className="badge blue">{perms[p]}</span>)}</div></td>{control(r.id)}
        </>}/>:
        <GridTable items={w.standards.filter(s=>matches(subject(s.subjectId),s.grade,s.city))} head={['费用科目','适用职级','发生城市','单位限额','处理策略','操作']} row={s=><>
          <td>{subject(s.subjectId)}</td><td>{s.grade==='*'?'全部职级':s.grade}</td><td>{s.city==='*'?'通用':s.city}</td>
          <td className="num">{yuan(s.ceiling)}</td><td><span className={'badge '+(s.hard?'red':'orange')}>{s.hard?'超标拦截':'超标预警'}</span></td>{control(s.id)}
        </>}/>}
    </section>
    {editing!==undefined&&(entity==='department'||entity==='subject'?<TreeForm entity={entity} {...props}/>:
      entity==='center'?<CenterForm {...props}/>:entity==='role'?<RoleForm {...props}/>:entity==='user'?<UserForm {...props}/>:<StandardForm {...props}/>)}
  </div>
}
function Audit(){
  const {w,name,open}=useApp()
  const [query,search]=useState(''),[q,setQ]=useState(''),[page,setPage]=useState(1)
  const [selected,show]=useState<Logs['rows'][number]>()
  useEffect(()=>{const timer=setTimeout(()=>{setQ(query);setPage(1)},260);return ()=>clearTimeout(timer)},[query])
  const {data,error,retry}=useResource<Logs>('logs?page='+page+'&q='+encodeURIComponent(q))
  function pretty(raw:string){
    try{return JSON.stringify(JSON.parse(raw),null,2)}catch{return raw}
  }
  return <div className="stack">
    <Heading title="审计日志" sub="追踪账号登录、后台配置、单据流转与资金变动。"/>
    <section className="panel">
      <div className="toolbar"><Filter value={query} set={search} placeholder="操作人、操作、对象或详情"/><button className="btn" onClick={retry}>刷新</button></div>
      {data?<><GridTable head={['时间','操作人','操作','对象','详情','查看']} items={data.rows} limit={25} onClick={show} row={l=><>
        <td>{stamp(l.createdAt)}</td><td>{name(l.actorId)}</td><td>{l.action}</td><td>{l.target}</td>
        <td><span className="ellipsis">{l.detail}</span></td><td><button className="text-link">详情</button></td>
      </>}/><Pager count={data.count} size={25} page={page} set={setPage}/></>:<Loading error={error} retry={retry}/>}
    </section>
    {selected&&<Modal title={selected.action} close={()=>show(undefined)}>
      <div className="stack"><small>{stamp(selected.createdAt)} · {name(selected.actorId)} · {selected.target}</small>
        <pre className="log-text">{pretty(selected.detail)||'—'}</pre>
        {selected.documentId&&w.docs.some(d=>d.id===selected.documentId)&&<button className="btn" onClick={()=>{show(undefined);open(selected.documentId!)}}>查看关联单据</button>}
      </div>
    </Modal>}
  </div>
}
export default function Admin(){
  const {page}=useApp()
  if(page==='templates')return <Templates/>
  if(page==='workflows')return <Workflows/>
  if(page==='audit')return <Audit/>
  return <Registry organization={page==='organization'}/>
}
