'use client'
import {useState} from 'react'
import {can,editable,isPrior,stamp,totalOf,yuan} from '@/lib/domain'
import type {Detail} from '@/lib/queries'
import type {Action} from '@/lib/documents'
import {Alert,Badge,FieldBox,GridTable,Loading,Modal,Select,Tabs,useApp,useResource} from './ui'
import {TypeIcon} from './art'

const taskLabels:Record<string,string>={WAIT:'等待中',PENDING:'待审批',APPROVED:'已通过',REJECTED:'已驳回',SKIPPED:'已跳过',TRANSFERRED:'已转签',CANCELLED:'已取消'}
const buttons={withdraw:'撤回单据',close:'关闭申请',pass:'通过',return:'驳回',transfer:'转签',add:'加签',pay:'确认核销'}
type Decision=keyof typeof buttons
function Information({doc:d}:{doc:Detail}){
  const {w,dept,name,subject,open}=useApp()
  const link=(id:string,code:string)=>w.docs.some(v=>v.id===id)?<button className="text-link" onClick={()=>open(id)}>{code}</button>:code
  return <>
    <dl className="info-grid">
      <div><dt>申请人</dt><dd>{name(d.authorId)}</dd></div>
      <div><dt>所属部门</dt><dd>{dept(d.deptId)}</dd></div>
      <div><dt>成本中心</dt><dd>{w.centers.find(c=>c.id===d.centerId)?.name}</dd></div>
      <div><dt>业务日期</dt><dd>{d.date}</dd></div>
      <div><dt>提交时间</dt><dd>{d.submittedAt?stamp(d.submittedAt):'—'}</dd></div>
      {d.fieldSnapshot.map(f=><div key={f.key}><dt>{f.label}</dt><dd>{d.fields[f.key]||'—'}{f.type==='money'&&d.fields[f.key]?' 元':''}</dd></div>)}
      {d.prior&&d.priorId&&<div><dt>事前申请</dt><dd>{link(d.priorId,d.prior.code)}</dd></div>}
      {d.loan&&d.loanId&&<><div><dt>关联借款</dt><dd>{link(d.loanId,d.loan.code)}</dd></div><div><dt>冲销金额</dt><dd>{yuan(d.offset)}</dd></div></>}
      {d.kind==='LOAN'&&d.status==='PAID'&&<><div><dt>待冲销</dt><dd>{yuan(d.outstanding)}</dd></div><div><dt>已预占</dt><dd>{yuan(d.reserved)}</dd></div><div><dt>可冲销</dt><dd>{yuan(d.outstanding-d.reserved)}</dd></div></>}
      {d.note&&<div className="full"><dt>备注</dt><dd>{d.note}</dd></div>}
    </dl>
    <section className="section-block"><h3>费用明细</h3>
      <GridTable head={['费用科目','发生城市','数量','金额','说明']} items={d.lines} row={l=><>
        <td>{subject(l.subjectId)}</td><td>{l.city||'—'}</td><td>{l.quantity}</td><td className="num">{yuan(l.amount)}</td><td className="long-text">{l.memo||'—'}</td>
      </>}/>
    </section>
    {!!d.invoices.length&&<section className="section-block">
      <div className="between"><h3>发票明细</h3><b>合计 {yuan(totalOf(d.invoices))}</b></div>
      <GridTable head={['发票号码','销售方','开票日期','价税合计']} items={d.invoices} row={i=><>
        <td>{i.number}</td><td>{i.seller}</td><td>{i.date}</td><td className="num">{yuan(i.amount)}</td>
      </>}/>
    </section>}
    {!!d.allocations.length&&<section className="section-block"><h3>预算分摊快照</h3>
      <div className="detail-list">{d.allocations.map(a=>{
        const b=w.budgets.find(b=>b.id===a.budgetId)
        return <div key={a.budgetId}><span>{b?[b.deptId?dept(b.deptId):w.centers.find(c=>c.id===b.centerId)?.name,b.period,subject(b.subjectId)].join(' · '):'受限预算'}</span><b>{yuan(a.amount)}</b></div>
      })}</div></section>}
    {d.payment&&<section className="section-block"><h3>核销流水</h3><dl className="info-grid">
      <div><dt>{d.payment.direction==='IN'?'实际收款':'实际付款'}</dt><dd>{yuan(d.payment.amount)}</dd></div>
      <div><dt>流水号</dt><dd>{d.payment.serial}</dd></div>
      <div><dt>交易参考号</dt><dd>{d.payment.reference}</dd></div>
      <div><dt>经办人</dt><dd>{name(d.payment.cashierId)}</dd></div>
      <div><dt>核销时间</dt><dd>{stamp(d.payment.createdAt)}</dd></div>
    </dl></section>}
  </>
}
function History({doc:d}:{doc:Detail}){
  const {name}=useApp()
  const tasks=[...d.tasks].sort((a,b)=>a.cycle-b.cycle||a.step-b.step)
  return <>
    {!!tasks.length&&<section className="section-block">
      <h3>{d.workflow||'历次审批'}</h3>
      <ol className="timeline">{tasks.map(t=><li key={t.id} className={t.status}>
        <div className="between"><b>第 {t.cycle} 轮 · {t.label} · {name(t.userId)}</b>
          <span className={'badge '+(t.status==='PENDING'?'blue':t.status==='REJECTED'?'red':t.status)}>{taskLabels[t.status]}</span></div>
        <small>{t.extra?'加签':t.mode==='OR'?'或签':'会签'}{t.actedAt?' · '+stamp(t.actedAt):''}</small>
        {t.comment&&<p>{t.comment}</p>}
      </li>)}</ol>
      {!!d.copies.length&&<small>抄送给 {d.copies.map(c=>name(c.userId)).join('、')}</small>}
    </section>}
    <section className="section-block"><h3>操作记录</h3>
      <ol className="timeline">{d.logs.map(l=><li key={l.id}><b>{l.action} · {name(l.actorId)}</b><small>{stamp(l.createdAt)}</small><p>{l.detail}</p></li>)}</ol>
    </section>
  </>
}
function DocumentView({doc:d,close,retry}:{doc:Detail,close:()=>void,retry:()=>void}){
  const {w,name,typeName,has,create,save}=useApp()
  const [tab,setTab]=useState('单据详情'),[op,choose]=useState<Decision>()
  const [comment,write]=useState(''),[back,setBack]=useState(''),[target,setTarget]=useState(''),[reference,setReference]=useState('')
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const mine=d.authorId===w.userId
  const current=d.tasks.filter(t=>t.cycle===d.cycle&&t.step===d.step)
  const pending=current.filter(t=>t.status==='PENDING')
  const allowed:Decision[]=[]
  if(mine&&d.status==='SUBMITTED')allowed.push('withdraw')
  if(mine&&isPrior(d.kind)&&d.status==='APPROVED'&&!w.docs.some(c=>c.priorLock===d.id))allowed.push('close')
  if(!mine&&has('PAY')&&d.status==='PAYABLE')allowed.push('pay')
  if(!mine&&has('APPROVE')&&pending.some(t=>t.userId===w.userId))allowed.push('transfer','add','return','pass')
  const people=w.people.filter(p=>p.active&&p.id!==d.authorId&&can(p.roles,'APPROVE')&&!current.some(t=>t.userId===p.id&&['PENDING','APPROVED'].includes(t.status)))
  const canEdit=mine&&has('CREATE')&&editable(d.status)&&w.templates.some(t=>t.kind===d.kind&&t.enabled)
  const title=<><TypeIcon kind={d.kind}/>{typeName(d.kind)}<Badge status={d.status}/></>
  async function confirm(op:Decision){
    if(busy)return
    setBusy(true)
    const version={id:d.id,version:d.version}
    try{
      const a:Action=op==='withdraw'||op==='close'?{op,...version}:op==='pay'?{op,reference,...version}:{
        op,comment,...version,target:op==='transfer'||op==='add'?target:undefined,back:op==='return'&&back!==''?+back:undefined
      }
      await save(a,op==='pay'?'已登记核销流水':buttons[op]+'成功')
      close()
    }catch(e){setError(e instanceof Error?e.message:'操作未完成');setBusy(false)}
  }
  const backToDetails=()=>{choose(undefined);setError('')}
  const incoming=d.kind==='REPAY'
  return <Modal title={title} width={op?560:820} close={()=>{if(!busy)close()}} footer={op?<><Alert>{error}</Alert>
    {error&&<button className="text-link" onClick={retry}>刷新详情</button>}
    <button className="btn" disabled={busy} onClick={backToDetails}>取消</button>
    <button className={'btn '+(op==='return'?'danger':'primary')}
      disabled={busy||op==='return'&&!comment.trim()||op==='pay'&&!reference.trim()||['transfer','add'].includes(op)&&!target}
      onClick={()=>confirm(op)}>{busy?'处理中…':op==='pay'?'登记核销':'确认'+buttons[op]}</button>
  </>:<>
    <button className="btn" onClick={close}>关闭</button>
    {canEdit&&<button className="btn primary" onClick={()=>create(d.kind,d)}>编辑单据</button>}
    {allowed.map(action=><button key={action} className={'btn '+(action==='pass'||action==='pay'?'primary':action==='return'?'danger':'')} onClick={()=>choose(action)}>{buttons[action]}</button>)}
  </>}>
    <div className="stack">
      <div className="doc-lead"><div><h2>{d.title}</h2><small>{d.code} · {name(d.authorId)}</small></div><strong>{yuan(d.total)}</strong></div>
      <Alert kind="warn">{d.risks.join('；')}</Alert>
      {op?<>
        {op==='withdraw'||op==='close'?<Alert kind="warn">{op==='withdraw'?'撤回后将取消在途审批，释放本单冻结的预算、发票和借款预占。可修改后再次提交。':'关闭后将释放申请所冻结的预算，不能再关联该申请。'}</Alert>:
          op==='pay'?<>
            <div className="detail-list"><div><span>冲销借款</span><b>{yuan(d.offset)}</b></div>
              <div><span>{incoming?'实收金额':'实付金额'}</span><b>{yuan(incoming?d.total:d.total-d.offset)}</b></div></div>
            <Alert kind="info">请在完成实际{incoming?'收款':'付款'}后登记。核销会结转预算和借款，系统不会发起银行转账。</Alert>
            <FieldBox label="交易参考号" required><input disabled={busy} value={reference} onChange={e=>setReference(e.target.value)} maxLength={64} placeholder="银行流水或全额冲销凭证编号"/></FieldBox>
          </>:<>
            {op==='return'&&<FieldBox label="驳回至"><Select value={back} set={setBack} empty="发起人（释放占用）" values={d.plan.slice(0,d.step).map((s,i)=>[String(i),s.name+'（保留占用）'])}/></FieldBox>}
            {(op==='transfer'||op==='add')&&<FieldBox label={buttons[op]+'给'} required>
              <Select value={target} set={setTarget} empty="请选择审批人" values={people.map(p=>[p.id,p.name+' · '+p.grade])}/>
              <small>{op==='add'?'加签人必须通过，您仍需表决。':'转签后由对方替您审批。'}</small>
            </FieldBox>}
            <FieldBox label={op==='return'?'驳回原因':'审批意见'} required={op==='return'}><textarea maxLength={500} disabled={busy} value={comment} onChange={e=>write(e.target.value)}/></FieldBox>
          </>}
      </>:<>
        {!!pending.length&&<Alert kind="info">{pending[0].label} · 等待 {pending.map(t=>name(t.userId)).join('、')} 处理</Alert>}
        {d.status==='RETURNED'&&<Alert>{d.tasks.find(t=>t.cycle===d.cycle&&t.status==='REJECTED')?.comment}</Alert>}
        <div className="detail-tabs"><Tabs tabs={['单据详情','审批与操作记录']} value={tab} set={setTab}/></div>
        {tab==='单据详情'?<Information doc={d}/>:<History doc={d}/>}
      </>}
    </div>
  </Modal>
}
export default function Viewer({id,close}:{id:string,close:()=>void}){
  const {data,error,retry}=useResource<Detail>('documents/'+encodeURIComponent(id))
  return data?<DocumentView key={id} doc={data} retry={retry} close={close}/>:<Modal title="单据详情" close={close}><Loading error={error} retry={retry}/></Modal>
}
