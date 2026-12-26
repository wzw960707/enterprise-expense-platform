'use client'
import {useState} from 'react'
import {Download,TriangleAlert} from 'lucide-react'
import {states,yuan,stamp,sum} from '@/lib/domain'
import {pages} from '@/lib/navigation'
import {Avatar,Badge,Filter,GridTable,Heading,Select,Tabs,downloadCSV,useApp} from './ui'
import {TypeIcon} from './art'
import type {Summary} from '@/lib/queries'
export default function Records(){
  const {w,page,open,name,typeName,dept,tab}=useApp()
  const [q,setQ]=useState(''),[kind,setKind]=useState(''),[risk,setRisk]=useState(''),[state,setState]=useState(page==='documents'?tab:'')
  const [mode,setMode]=useState(page==='approvals'?tab||'pending':page==='payments'?'PAYABLE':page==='review'?'pending':'all')
  const mine=w.docs.filter(d=>d.authorId===w.userId)
  const loans=mine.filter(d=>d.kind==='LOAN')
  const data=page==='documents'?mine:page==='loans'?loans:w.docs
  const modes:Record<string,(d:Summary)=>boolean>={
    pending:d=>d.pending,acted:d=>d.acted,cc:d=>d.copied,all:()=>true,
    PAYABLE:d=>d.status==='PAYABLE',PAID:d=>d.status==='PAID',
    review:d=>!['DRAFT','WITHDRAWN'].includes(d.status),risks:d=>!!d.risks.length&&d.status==='SUBMITTED'
  }
  const rows=data.filter(d=>modes[mode](d)&&(!kind||d.kind===kind)&&(!risk||d.risks.length)&&(!state||d.status===state)
    &&[d.code,d.title,name(d.authorId),d.payment?.reference,d.payment?.serial].join(' ').toLowerCase().includes(q.toLowerCase()))
  const tabs:[string,string,number?][]=page==='approvals'?[['pending','待我审批',w.docs.filter(d=>d.pending).length],['acted','我已审批'],['cc','抄送我的']]:
    page==='payments'?[['PAYABLE','待付款 / 收款',w.docs.filter(d=>d.status==='PAYABLE').length],['PAID','收付流水']]:
    page==='review'?[['pending','待我稽核',w.docs.filter(d=>d.pending).length],['risks','风险单据'],['review','全部单据']]:[]
  const invoices=mine.flatMap(d=>d.invoices.map(i=>({...i,doc:d}))).filter(i=>[i.number,i.seller,i.doc.code].join('').toLowerCase().includes(q.toLowerCase()))
  const pay=page==='payments',loan=page==='loans',invoice=page==='invoices'
  const head=['单据标题','单据编号','申请人','部门','类型','金额（元）','状态','业务日期','流水号','交易参考号','收付方向','实收付（元）','冲销（元）']
  const history=pay&&mode==='PAID'
  const amount=(d:Summary)=>d.kind==='REPAY'?d.total:d.total-d.offset
  return <div className="stack">
    <Heading title={pages[page]} sub={pay?'确认银行实际收付款后登记核销，借款和预算将自动结转。':loan?'核销后的借款可在报销单中抵扣，也可通过还款单归还。':invoice?'根据单据中的发票明细自动归集，提交时全平台查重。':undefined}>
      <button className="btn" onClick={()=>invoice?downloadCSV('发票',[['发票号','销售方','金额（元）','开票日期','单据编号'],...invoices.map(i=>[i.number,i.seller,i.amount/100,i.date,i.doc.code])]):downloadCSV(pages[page],[head,...rows.map(d=>[d.title,d.code,name(d.authorId),dept(d.deptId),typeName(d.kind),d.total/100,states[d.status],d.date,d.payment?.serial||'',d.payment?.reference||'',d.kind==='REPAY'?'收':'付',amount(d)/100,d.offset/100])])}><Download size={16}/>导出 CSV</button>
    </Heading>
    {(loan||pay)&&<div className="tiles">{(loan?[['待冲销余额',yuan(sum(loans,d=>d.outstanding))],['已预占',yuan(sum(loans,d=>d.reserved))],['可冲销',yuan(sum(loans,d=>d.outstanding-d.reserved))]]:
      [['单据数量',rows.length],['收款金额',yuan(sum(rows.filter(d=>d.kind==='REPAY'),amount))],['付款金额',yuan(sum(rows.filter(d=>d.kind!=='REPAY'),amount))]]).map(([k,v])=><article className="panel" key={k}><small>{k}</small><strong>{v}</strong></article>)}</div>}
    <section className="panel">
      {tabs.length>0&&<div className="panel-title"><Tabs value={mode} set={setMode} tabs={tabs}/></div>}
      <div className="toolbar">
        <Filter value={q} set={setQ} placeholder={invoice?'发票号 / 销售方 / 单据编号':pay?'单据 / 流水 / 参考号':'搜索标题、编号或申请人'}/>
        {!invoice&&!loan&&<Select values={w.templates.map(t=>[t.kind,t.name])} value={kind} set={setKind} empty="全部类型"/>}
        {!pay&&!invoice&&<Select values={Object.entries(states)} value={state} set={setState} empty="全部状态"/>}
        {!invoice&&<Select values={['有风险']} value={risk} set={setRisk} empty="全部风险"/>}
      </div>
      {invoice?<GridTable items={invoices} head={['发票号','销售方','开票日期','价税合计','关联单据','查重占用']} onClick={i=>open(i.doc.id)} row={i=><>
        <td>{i.number}</td><td>{i.seller}</td><td>{i.date}</td><td>{yuan(i.amount)}</td><td><button className="text-link">{i.doc.code}</button></td><td>{['DRAFT','RETURNED','WITHDRAWN'].includes(i.doc.status)?'未占用':'已占用'}</td></>}/>:
      <GridTable items={rows} onClick={d=>open(d.id)} head={['单据信息','单据类型','申请人','金额',...(loan?['待冲销','已预占']:pay?['实际收付',history?'流水 / 参考号':'冲销借款']:['状态','当前节点']),history?'核销时间':'更新时间','操作']} row={d=><>
        <td><div className="doc-cell"><TypeIcon kind={d.kind}/><div><b>{d.title}</b><small>{d.code}</small></div>{!!d.risks.length&&<span className="risk-label" title={d.risks.join('，')}><TriangleAlert size={13}/>风险</span>}</div></td>
        <td>{typeName(d.kind)}</td><td><div className="row"><Avatar id={d.authorId} size={25}/>{name(d.authorId)}</div></td><td className="num">{yuan(d.total)}</td>
        {loan?<><td>{yuan(d.outstanding)}</td><td>{yuan(d.reserved)}</td></>:pay?<><td>{d.kind==='REPAY'?'收 ':'付 '}{yuan(amount(d))}</td><td>{history?<>{d.payment?.serial}<small>{d.payment?.reference}</small></>:yuan(d.offset)}</td></>:<><td><Badge status={d.status}/></td><td>{d.tasks.find(t=>t.status==='PENDING')?.label||'—'}</td></>}
        <td>{stamp(history?d.payment!.createdAt:d.updatedAt)}</td><td><button className="text-link">{d.pending?'审批':pay&&!history?'核销':'详情'}</button></td>
      </>}/>}
    </section>
  </div>
}
