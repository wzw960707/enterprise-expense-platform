'use client'
import {useState} from 'react'
import {Plus,Trash2} from 'lucide-react'
import {docSchema,isClaim,isExpense,isPrior,toCents,totalOf,yuan,type DocForm,type Kind} from '@/lib/domain'
import type {Detail} from '@/lib/queries'
import type {Preview} from '@/lib/documents'
import {Alert,FieldBox,Modal,MoneyInput,Select,api,decimal,message,useApp} from './ui'
import {TypeIcon} from './art'

type Line=Omit<DocForm['lines'][number],'amount'|'quantity'>&{amount:string,quantity:string}
type Invoice=Omit<DocForm['invoices'][number],'amount'>&{amount:string}
const blankLine=():Line=>({subjectId:'',quantity:'1',city:'',memo:'',amount:''})
const blankInvoice=(date:string):Invoice=>({date,number:'',seller:'',amount:''})
const amount=(v:string)=>Math.max(0,toCents(v))

function Review({preview,form}:{preview:Preview,form:DocForm}){
  const {name,subject}=useApp()
  return <div className="stack">
    <div className="doc-lead"><div><h2>{form.title||'未填写标题'}</h2><small>{form.date} · {form.lines.length} 条明细</small></div><strong>{yuan(totalOf(form.lines))}</strong></div>
    <Alert>{[preview.issue,...preview.blocked].filter(Boolean).join('；')}</Alert>
    <Alert kind="warn">{preview.risks.join('；')}</Alert>
    <div className="detail-list">{form.lines.map((l,i)=><div key={i}><span>{subject(l.subjectId)}　{l.city} × {l.quantity}</span><b>{yuan(l.amount)}</b></div>)}
      {!!form.invoices.length&&<div><span>发票合计</span><b>{yuan(totalOf(form.invoices))}</b></div>}
      {!!form.offset&&<div><span>冲销借款</span><b>{yuan(form.offset)}</b></div>}
      {!isPrior(form.kind)&&<div><span>{form.kind==='REPAY'?'预计收款':'预计付款'}</span><b>{yuan(totalOf(form.lines)-(form.kind==='REPAY'?0:form.offset))}</b></div>}
    </div>
    {!!preview.budgets.length&&<section className="section-block"><h3>预算检查</h3><div className="detail-list">{preview.budgets.map((b,i)=>
      <div key={i}><span>{b.name}<small>当前可用 {yuan(b.available)}</small></span><b>新增冻结 {yuan(b.freeze)}</b></div>)}</div></section>}
    {preview.route&&<section className="section-block"><h3>审批路径 · {preview.route.name}</h3>
      <ol className="timeline">{preview.route.plan.map((s,i)=><li key={i}><b>{s.name}</b><small>{s.mode==='AND'?'会签':'或签'} · {s.users.map(name).join('、')}</small></li>)}</ol>
      {!!preview.route.cc.length&&<small>抄送给 {preview.route.cc.map(name).join('、')}</small>}
    </section>}
  </div>
}

export default function Editor({kind,doc,close}:{kind:Kind,doc?:Detail,close:()=>void}){
  const {w,save,dept}=useApp()
  const template=w.templates.find(t=>t.kind===kind)!
  const [title,setTitle]=useState(doc?.title||''),[note,setNote]=useState(doc?.note||''),[date,setDate]=useState(doc?.date||w.today)
  const [fields,setFields]=useState<Record<string,string>>(doc?.fields||{})
  const [lines,setLines]=useState<Line[]>(()=>doc?.lines.length?doc.lines.map(l=>({...l,amount:decimal(l.amount),quantity:String(l.quantity)})):[blankLine()])
  const [invoices,setInvoices]=useState<Invoice[]>(()=>doc?.invoices.length?doc.invoices.map(i=>({...i,amount:decimal(i.amount)})):template.requireInvoice?[blankInvoice(w.today)]:[])
  const [loanId,setLoan]=useState(doc?.loanId||''),[offset,setOffset]=useState(doc?.offset?decimal(doc.offset):'')
  const [priorId,setPrior]=useState(doc?.priorId||'')
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const [check,setCheck]=useState<{form:DocForm,preview:Preview}>()
  const total=lines.reduce((n,l)=>n+amount(l.amount),0)
  const invoiceTotal=invoices.reduce((n,i)=>n+amount(i.amount),0)
  const repay=kind==='REPAY',expense=isExpense(kind)
  const mine=w.docs.filter(d=>d.authorId===w.userId)
  const loans=mine.filter(d=>d.kind==='LOAN'&&d.status==='PAID'&&d.outstanding>d.reserved)
  const priors=mine.filter(d=>isPrior(d.kind)&&d.status==='APPROVED'&&d.deptId===w.me.deptId&&d.centerId===w.me.centerId&&!mine.some(c=>c.priorLock===d.id))
  const subjects=w.subjects.filter(s=>{
    let current:typeof s|undefined=s
    while(current?.active&&current.parentId)current=w.subjects.find(p=>p.id===current!.parentId)
    return current?.active
  })
  const changeLine=(i:number,p:Partial<Line>)=>setLines(lines.map((l,j)=>i===j?{...l,...p}:l))
  const changeInvoice=(i:number,p:Partial<Invoice>)=>setInvoices(invoices.map((v,j)=>i===j?{...v,...p}:v))
  function build(draft:boolean):DocForm{
    if(!date)throw Error('请填写业务日期')
    const details=lines.filter(l=>!draft||l.amount||l.subjectId||l.memo||l.city)
    for(const [i,l] of details.entries()){
      if(!l.subjectId)throw Error('请选择第 '+(i+1)+' 行费用科目')
      if(!/^\d+$/.test(l.quantity)||+l.quantity<1||+l.quantity>9999)throw Error('明细数量应为 1–9999 的整数')
      if(toCents(l.amount)<0)throw Error('明细金额最多保留两位小数')
    }
    const receipts=invoices.filter(v=>v.number||v.amount||v.seller)
    if(receipts.some(v=>!v.seller.trim()||!v.number.trim()||!v.date||toCents(v.amount)<=0))throw Error('请补全发票号码、销售方、开票日期和金额')
    if(!repay&&loanId&&toCents(offset)<0)throw Error('请检查冲销金额，最多保留两位小数')
    return docSchema.parse({
      id:doc?.id,version:doc?.version,kind,title,note,date,fields,priorId:priorId||null,loanId:loanId||null,
      offset:repay?total:loanId?toCents(offset):0,
      lines:details.map(l=>({...l,quantity:+l.quantity,amount:toCents(l.amount)})),
      invoices:receipts.map(v=>({...v,amount:toCents(v.amount)}))
    })
  }
  async function act(op:'draft'|'submit'|'preview'){
    if(busy)return
    setBusy(true);setError('')
    try{
      const form=check?.form||build(op==='draft')
      if(op==='preview'){
        const preview=await api<Preview>('action',{op,form})
        setCheck({form,preview})
      }else{
        await save({op,form},op==='draft'?'草稿已保存':'已提交审批')
        close()
      }
    }catch(e){setError(e instanceof Error&&'issues' in e?(e.issues as {message:string}[])[0].message:message(e))}
    finally{setBusy(false)}
  }
  return <Modal title={<><TypeIcon kind={kind}/>{check?'提交确认 · ':doc?'编辑':''}{template.name}</>} close={()=>{if(!busy)close()}} width={860}
    footer={<>
      <Alert>{error}</Alert>
      <span className="money-total">合计 <strong>{yuan(total)}</strong></span>
      {check?<><button className="btn" disabled={busy} onClick={()=>{setCheck(undefined);setError('')}}>返回修改</button>
        <button className="btn primary" disabled={busy||!!check.preview.issue||!!check.preview.blocked.length} onClick={()=>act('submit')}>确认提交</button></>:
        <><button className="btn" disabled={busy} onClick={()=>act('draft')}>保存草稿</button>
        <button className="btn primary" disabled={busy} onClick={()=>act('preview')}>{busy?'处理中…':'检查并提交'}</button></>}
    </>}>
    {check?<Review {...check}/>:<fieldset disabled={busy} className="stack">
      <section className="section-block">
        <div className="between"><h3>基本信息</h3><small>{w.me.name} · {dept(w.me.deptId)} · {w.centers.find(c=>c.id===w.me.centerId)?.name}</small></div>
        <div className="form-grid">
          <FieldBox label="单据标题" required><input value={title} placeholder="请简述业务事由" maxLength={100} onChange={e=>setTitle(e.target.value)}/></FieldBox>
          <FieldBox label="业务日期" required><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></FieldBox>
          {template.fields.map(f=>{
            const value=fields[f.key]||'',set=(v:string)=>setFields({...fields,[f.key]:v})
            return <FieldBox key={f.key} label={f.label} required={f.required}>
              {f.type==='select'?<Select values={f.options} value={value} set={set} empty="请选择"/>:
                f.type==='money'?<MoneyInput value={value} set={set} placeholder="金额（元）"/>:
                <input type={f.type==='date'?'date':'text'} inputMode={f.type==='number'?'decimal':undefined} maxLength={500} value={value} onChange={e=>set(e.target.value)}/>}
            </FieldBox>
          })}
          {expense&&<FieldBox label="关联事前申请" full><Select value={priorId} set={setPrior} empty="不关联" values={[
            ...priors.map(d=>[d.id,d.code+' · '+d.title+' · '+yuan(d.total)] as [string,string]),
            ...(priorId&&!priors.some(d=>d.id===priorId)?[[priorId,'原申请已不可用，请重新选择'] as [string,string]]:[])
          ]}/></FieldBox>}
          <FieldBox label="备注" full><textarea rows={2} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)} placeholder="补充说明（选填）"/></FieldBox>
        </div>
      </section>
      <section className="section-block">
        <div className="between"><h3>费用明细</h3><button className="text-link" disabled={lines.length>=100} onClick={()=>setLines([...lines,blankLine()])}><Plus size={15}/>添加明细</button></div>
        <small>金额填写整行合计，数量用于核对每单位限额。适用城市标准时请填写发生城市。</small>
        {lines.map((l,i)=><div key={i} className="entry-grid lines">
          <FieldBox label="费用科目" required><Select empty="选择科目" values={subjects.map(s=>[s.id,s.code+' '+s.name])} value={l.subjectId} set={subjectId=>changeLine(i,{subjectId})}/></FieldBox>
          <FieldBox label="发生城市"><input value={l.city} maxLength={50} onChange={e=>changeLine(i,{city:e.target.value})}/></FieldBox>
          <FieldBox label="数量" required><input type="number" min="1" max="9999" value={l.quantity} onChange={e=>changeLine(i,{quantity:e.target.value})}/></FieldBox>
          <FieldBox label="金额（元）" required><MoneyInput value={l.amount} set={v=>changeLine(i,{amount:v})}/></FieldBox>
          <FieldBox label="明细说明"><input value={l.memo} maxLength={180} onChange={e=>changeLine(i,{memo:e.target.value})}/></FieldBox>
          <button className="icon" aria-label="删除明细" disabled={lines.length===1} onClick={()=>setLines(lines.filter((_,j)=>j!==i))}><Trash2 size={16}/></button>
        </div>)}
      </section>
      {(repay||isClaim(kind))&&<section className="section-block">
        <h3>借款冲销</h3>
        <div className="form-grid">
          <FieldBox label="关联借款" required={repay}><Select value={loanId} set={v=>{setLoan(v);setOffset('')}} empty={repay?'请选择借款':'不冲销'} values={[
            ...loans.map(d=>[d.id,d.title+' · '+d.code+' · 可用 '+yuan(d.outstanding-d.reserved)] as [string,string]),
            ...(loanId&&!loans.some(d=>d.id===loanId)?[[loanId,'原借款无可用余额'] as [string,string]]:[])
          ]}/></FieldBox>
          {(loanId||repay)&&<FieldBox label="冲销金额（元）" required><MoneyInput value={repay?decimal(total):offset} disabled={repay} set={setOffset}/></FieldBox>}
        </div>
        {repay&&!loans.length&&<Alert kind="warn">当前没有可还款的借款。</Alert>}
        {loanId&&!repay&&<small>预计实付 {yuan(total-amount(offset))}</small>}
      </section>}
      <section className="section-block">
        <div className="between"><h3>发票明细{template.requireInvoice?'（必填）':''}</h3><button className="text-link" disabled={invoices.length>=100} onClick={()=>setInvoices([...invoices,blankInvoice(w.today)])}><Plus size={15}/>添加发票</button></div>
        {invoices.map((v,i)=><div className="entry-grid receipts" key={i}>
          <FieldBox label="发票号码"><input maxLength={32} value={v.number} onChange={e=>changeInvoice(i,{number:e.target.value})}/></FieldBox>
          <FieldBox label="销售方"><input maxLength={80} value={v.seller} onChange={e=>changeInvoice(i,{seller:e.target.value})}/></FieldBox>
          <FieldBox label="开票日期"><input type="date" max={w.today} value={v.date} onChange={e=>changeInvoice(i,{date:e.target.value})}/></FieldBox>
          <FieldBox label="价税合计（元）"><MoneyInput value={v.amount} set={amount=>changeInvoice(i,{amount})}/></FieldBox>
          <button className="icon" aria-label="删除发票" onClick={()=>setInvoices(invoices.filter((_,j)=>j!==i))}><Trash2 size={16}/></button>
        </div>)}
        <small>发票合计 {yuan(invoiceTotal)}{template.requireInvoice&&invoiceTotal<total?'，还差 '+yuan(total-invoiceTotal):''}</small>
      </section>
    </fieldset>}
  </Modal>
}
