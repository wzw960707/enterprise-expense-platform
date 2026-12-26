'use client'
import {useState} from 'react'
import {ArrowDown,ArrowUp,ChevronRight,Plus,Trash2} from 'lucide-react'
import {baseStep,can,distinct,fieldTypes,kinds,rules,toCents,yuan,type Field,type Flow,type Kind,type Step} from '@/lib/domain'
import type {Workspace} from '@/lib/queries'
import {Alert,ConfigDialog,FieldBox,FormField,GridTable,Heading,MoneyInput,Select,Toggle,decimal,useApp} from './ui'
import {TypeIcon} from './art'

type Template=Workspace['templates'][number]
function Order<T>({items,set,index,what}:{items:T[],set:(items:T[])=>void,index:number,what:string}){
  function move(by:number){
    const next=items.slice()
    next.splice(index+by,0,...next.splice(index,1))
    set(next)
  }
  return <div className="row">
    <button className="mini" type="button" aria-label={'上移'+what} disabled={!index} onClick={()=>move(-1)}><ArrowUp size={14}/></button>
    <button className="mini" type="button" aria-label={'下移'+what} disabled={index===items.length-1} onClick={()=>move(1)}><ArrowDown size={14}/></button>
    <button className="mini" type="button" aria-label={'删除'+what} onClick={()=>set(items.filter((_,i)=>i!==index))}><Trash2 size={14}/></button>
  </div>
}
function TemplateForm({item,close}:{item:Template,close:()=>void}){
  const [name,setName]=useState(item.name),[pattern,setPattern]=useState(item.pattern)
  const [enabled,setEnabled]=useState(item.enabled),[requireInvoice,setInvoice]=useState(item.requireInvoice)
  const [fields,setFields]=useState(()=>item.fields.map(f=>({...f,options:f.options.join('，')})))
  const update=(i:number,patch:Partial<typeof fields[number]>)=>setFields(fields.map((f,j)=>i===j?{...f,...patch}:f))
  return <ConfigDialog title={'配置单据 · '+item.name} width={810} close={close} build={()=>({
    op:'config',entity:'template',kind:item.kind,version:item.version,enabled,requireInvoice,name,pattern,
    fields:fields.map(f=>({...f,options:f.type==='select'?distinct(f.options.split(/[,，\n]/).map(s=>s.trim()).filter(Boolean)):[]}))
  })}>
    <div className="form-grid">
      <FormField label="单据名称" value={name} set={setName}/>
      <FormField label="单据编号规则" value={pattern} set={setPattern}/>
      <Toggle label="启用模板" on={enabled} set={setEnabled}/>
      <Toggle label="强制发票足额" on={requireInvoice} set={setInvoice}/>
    </div>
    <small>编号由大写字母、数字或短横线前缀，可选日期 {'{YYYY}、{YYYYMM}、{YYYYMMDD}'} 和流水号 {'{SEQ}'} 组成。已提交的单据保留提交时的字段快照。</small>
    <div className="between"><h3>动态字段 · {fields.length} / 40</h3>
      <button type="button" className="text-link" disabled={fields.length>=40} onClick={()=>setFields([...fields,{key:'',type:'text',label:'',required:false,options:''}])}><Plus size={16}/>添加字段</button>
    </div>
    {fields.map((f,i)=><div key={i} className="designer">
      <div className="between"><b>字段 {i+1}</b><Order items={fields} index={i} set={setFields} what="字段"/></div>
      <div className="form-grid three">
        <FormField label="字段名称" value={f.label} set={label=>update(i,{label})}/>
        <FormField label="字段编码" placeholder="如 project_code" maxLength={36} value={f.key} set={key=>update(i,{key})}/>
        <FieldBox label="字段类型" required><Select value={f.type} set={v=>update(i,{type:v as Field['type']})} values={Object.entries(fieldTypes)}/></FieldBox>
        {f.type==='select'&&<FormField full label="选项（逗号分隔）" maxLength={4050} value={f.options} set={options=>update(i,{options})}/>}
        <Toggle label="必填" on={f.required} set={required=>update(i,{required})}/>
      </div>
    </div>)}
  </ConfigDialog>
}
export function Templates(){
  const {w}=useApp()
  const [selected,set]=useState<Template>()
  return <div className="stack">
    <Heading title="单据配置" sub="维护七类业务单据的名称、编号、发票要求和动态字段。"/>
    <section className="panel">
      <GridTable items={w.templates} head={['业务单据','编号规则','动态字段','发票要求','状态','操作']} row={t=><>
        <td><div className="row"><TypeIcon kind={t.kind}/><div><b>{t.name}</b><small>{t.kind} · v{t.version+1}</small></div></div></td>
        <td>{t.pattern}</td><td className="long-text">{t.fields.map(f=>f.label+(f.required?' *':'')).join('、')||'—'}</td>
        <td>{t.requireInvoice?'足额必填':'选填'}</td><td><span className={'badge '+(t.enabled?'green':'')}>{t.enabled?'启用':'停用'}</span></td>
        <td><button className="text-link" onClick={()=>set(t)}>配置</button></td>
      </>}/>
    </section>
    {selected&&<TemplateForm item={selected} close={()=>set(undefined)}/>}
  </div>
}

function draftStep(s:Step){
  return {...s,min:s.min?decimal(s.min):'',max:s.max?decimal(s.max):''}
}
type DraftStep=ReturnType<typeof draftStep>
const toggle=<T,>(a:T[],v:T,add:boolean)=>add?[...a,v]:a.filter(item=>item!==v)
function FlowForm({item,close}:{item?:Flow,close:()=>void}){
  const {w,dept,typeName}=useApp()
  const [name,setName]=useState(item?.name||''),[enabled,setEnabled]=useState(item?.enabled??true)
  const [priority,setPriority]=useState(String(item?.priority??Math.max(0,...w.flows.map(f=>f.priority))+1))
  const [types,setTypes]=useState<Kind[]>(item?.kinds||[]),[cc,setCc]=useState<string[]>(item?.cc||[])
  const [steps,setSteps]=useState((item?.steps||[baseStep]).map(draftStep))
  const update=(i:number,patch:Partial<DraftStep>)=>setSteps(steps.map((s,j)=>i===j?{...s,...patch}:s))
  const people=w.people.filter(p=>p.active&&can(p.roles,'APPROVE'))
  const roles=w.roles.filter(r=>people.some(p=>p.roles.some(v=>v.id===r.id)))
  return <ConfigDialog title={item?'编辑审批流':'新增审批流'} close={close} width={850} build={()=>({
    op:'config',entity:'workflow',flow:{id:item?.id,version:item?.version,name,priority:+priority,enabled,kinds:types,cc,
      steps:steps.map(s=>({...s,min:toCents(s.min),max:toCents(s.max)}))}
  })}>
    <div className="form-grid">
      <FormField label="流程名称" value={name} set={setName}/>
      <FieldBox label="优先级（数字越小越优先）" required><input type="number" required min="1" max="9999" value={priority} onChange={e=>setPriority(e.target.value)}/></FieldBox>
      <Toggle label="启用流程" on={enabled} set={setEnabled}/>
    </div>
    <section className="section-block"><h3>适用单据</h3>
      <div className="row wrap">{kinds.map(k=><Toggle key={k} label={typeName(k)} on={types.includes(k)} set={on=>setTypes(toggle(types,k,on))}/>)}</div>
    </section>
    <Alert kind="info">按顺序执行满足所有条件的节点。会签需全部通过，或签只需一人通过。发起人不参与本人单据的审批。流程变更只影响后续提交。</Alert>
    <div className="between"><h3>审批节点 · {steps.length} / 30</h3>
      <button type="button" className="text-link" disabled={steps.length>=30} onClick={()=>setSteps([...steps,draftStep(baseStep)])}><Plus size={16}/>添加节点</button>
    </div>
    {steps.map((s,i)=><div className="designer" key={i}>
      <div className="between"><b>第 {i+1} 节点 · {s.name}</b><Order items={steps} set={setSteps} index={i} what="节点"/></div>
      <div className="form-grid three">
        <FormField label="节点名称" value={s.name} set={name=>update(i,{name})}/>
        <FieldBox label="审批人规则" required><Select value={s.rule} set={v=>update(i,{rule:v as Step['rule'],value:v==='UP'?'2':''})} values={Object.entries(rules)}/></FieldBox>
        <FieldBox label="审批方式" required><Select value={s.mode} set={v=>update(i,{mode:v as Step['mode']})} values={[[ 'OR','或签'],['AND','会签']]}/></FieldBox>
        {s.rule==='UP'&&<FieldBox label="向上层级" required><Select value={s.value} set={value=>update(i,{value})} values={Array.from({length:9},(_,i)=>String(i+1))}/></FieldBox>}
        {s.rule==='PERSON'&&<FieldBox label="指定审批人" required full><Select empty="请选择人员" value={s.value} set={value=>update(i,{value})} values={people.map(p=>[p.id,p.name+' · '+dept(p.deptId)])}/></FieldBox>}
        {s.rule==='ROLE'&&<FieldBox label="指定审批角色" required full><Select empty="请选择角色" value={s.value} set={value=>update(i,{value})} values={roles.map(r=>[r.id,r.name])}/></FieldBox>}
        <FieldBox label="单据类型"><Select value={s.kind} set={v=>update(i,{kind:v as Step['kind']})} empty="全部适用类型" values={types.map(k=>[k,typeName(k)])}/></FieldBox>
        <FieldBox label="申请人部门"><Select value={s.dept} set={dept=>update(i,{dept})} empty="全部部门" values={w.departments.map(d=>[d.id,d.name])}/></FieldBox>
        <FieldBox label="预算条件"><Select value={s.over} set={v=>update(i,{over:v as Step['over']})} empty="不限" values={[[ 'yes','超预算'],['no','未超预算']]}/></FieldBox>
        <FieldBox label="最低金额（元，含）"><MoneyInput value={s.min} set={min=>update(i,{min})} placeholder="不限"/></FieldBox>
        <FieldBox label="最高金额（元，含）"><MoneyInput value={s.max} set={max=>update(i,{max})} placeholder="0 表示不限"/></FieldBox>
        <Toggle label="仅风险单据" on={s.risk} set={risk=>update(i,{risk})}/>
      </div>
    </div>)}
    <section className="section-block"><h3>提交时抄送</h3>
      <div className="form-grid three">{w.people.filter(p=>p.active||cc.includes(p.id)).map(p=>
        <Toggle key={p.id} label={p.name+' · '+(p.active?dept(p.deptId):'已停用')} on={cc.includes(p.id)} set={on=>setCc(toggle(cc,p.id,on))}/>)}</div>
    </section>
  </ConfigDialog>
}
export function Workflows(){
  const {w,name,typeName,dept}=useApp()
  const [selected,set]=useState<Flow|'new'>()
  function describe(s:Step){
    const target=s.rule==='ROLE'?w.roles.find(r=>r.id===s.value)?.name:s.rule==='PERSON'?name(s.value):s.rule==='UP'?'向上 '+s.value+' 级':rules[s.rule]
    return [target,s.mode==='AND'?'会签':'或签',s.kind&&typeName(s.kind),s.dept&&dept(s.dept),s.min?'≥ '+yuan(s.min):'',s.max?'≤ '+yuan(s.max):'',s.over&&(s.over==='yes'?'超预算':'未超预算'),s.risk&&'有风险'].filter(Boolean).join(' · ')
  }
  return <div className="stack">
    <Heading title="审批流程" sub="按优先级使用首个适用且有匹配节点的启用流程。">
      <button className="btn primary" onClick={()=>set('new')}><Plus size={16}/>新增审批流</button>
    </Heading>
    {w.flows.map(f=><article className="panel flow-card" key={f.id}>
      <div className="between"><div className="row wrap"><h2>{f.name}</h2><span className={'badge '+(f.enabled?'green':'')}>{f.enabled?'启用':'停用'}</span><small>优先级 {f.priority}</small></div>
        <button className="btn" onClick={()=>set(f)}>编辑流程</button></div>
      <small>适用单据　{f.kinds.map(typeName).join('、')}</small>
      <div className="row wrap">{f.steps.map((s,i)=><div key={i} className="row flow-node">
        {!!i&&<ChevronRight size={15}/>}<div><b>{i+1}. {s.name}</b><small>{describe(s)}</small></div>
      </div>)}</div>
      <small>抄送给　{f.cc.map(name).join('、')||'无'}</small>
    </article>)}
    {selected&&<FlowForm item={selected==='new'?undefined:selected} close={()=>set(undefined)}/>}
  </div>
}
