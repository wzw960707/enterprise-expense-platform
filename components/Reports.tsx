'use client'
import {useState} from 'react'
import {Download,Plus} from 'lucide-react'
import {distinct,money,periods,sum,toCents,totalOf,yuan,stamp} from '@/lib/domain'
import type {Ledger,Workspace} from '@/lib/queries'
import {Donut,Trend} from './Home'
import {Alert,ConfigDialog,Empty,FieldBox,Filter,FormField,GridTable,Heading,Loading,Modal,MoneyInput,Select,decimal,downloadCSV,useApp,useResource} from './ui'

type Budget=Workspace['budgets'][number]
const policies:[string,string][]=[['hard','刚性控制 · 超额拦截'],['soft','柔性控制 · 超额预警']]
function BudgetForm({item,close,period}:{item?:Budget,close:()=>void,period:string}){
  const {w,dept}=useApp()
  const [scope,setScope]=useState(item?.centerId?'center':'dept')
  const [unit,setUnit]=useState(item?.centerId||item?.deptId||w.me.deptId)
  const [subjectId,setSubject]=useState(item?.subjectId||'')
  const [when,setWhen]=useState(item?.period||period||w.today.slice(0,4))
  const [limit,setLimit]=useState(item?decimal(item.limit):''),[note,setNote]=useState('')
  const [policy,setPolicy]=useState(item?.hard===false?'soft':'hard')
  const center=scope==='center'
  return <ConfigDialog title={item?'调整预算':'编制预算'} close={close} build={()=>({
    op:'config',entity:'budget',id:item?.id,version:item?.version,period:when,subjectId:subjectId||null,
    centerId:center?unit:null,deptId:center?null:unit,limit:toCents(limit),hard:policy==='hard',note
  })}>
    <div className="form-grid">
      <FieldBox label="预算归属" required><Select value={scope} disabled={!!item} set={v=>{setScope(v);setUnit(v==='center'?w.me.centerId:w.me.deptId)}} values={[[ 'dept','部门'],['center','成本中心']]}/></FieldBox>
      <FieldBox label={center?'成本中心':'所属部门'} required><Select value={unit} disabled={!!item} set={setUnit} values={center?w.centers.map(c=>[c.id,dept(c.deptId)+' / '+c.name]):w.departments.map(d=>[d.id,d.name])}/></FieldBox>
      <FieldBox label="预算期间" required><input value={when} disabled={!!item} required onChange={e=>setWhen(e.target.value)} placeholder="2026、2026-Q1 或 2026-01"/><small>年、季、月分别填写 2026、2026-Q1 或 2026-01</small></FieldBox>
      <FieldBox label="费用科目"><Select value={subjectId} disabled={!!item} set={setSubject} empty="全部科目" values={w.subjects.map(s=>[s.id,s.code+' '+s.name])}/><small>包含选中科目的下级科目</small></FieldBox>
      <FieldBox label="预算总额（元）" required><MoneyInput value={limit} set={setLimit} required/></FieldBox>
      <FieldBox label="控制策略" required><Select value={policy} set={setPolicy} values={policies}/></FieldBox>
      <FormField label={item?'调整原因':'编制说明'} value={note} set={setNote} full/>
    </div>
    {item&&<Alert kind="info">已使用 {yuan(item.spent)} · 已冻结 {yuan(item.frozen)}。调整只改变预算总额与控制策略。</Alert>}
  </ConfigDialog>
}
const delta=(v:number)=>v?(v>0?'+':'')+money(v):'—'
function LedgerDialog({item,close}:{item:Budget,close:()=>void}){
  const {w,dept,subject,name,open}=useApp()
  const {data,error,retry}=useResource<Ledger>('budget/'+encodeURIComponent(item.id))
  return <Modal title="预算流水" close={close} width={940}>
    <div className="stack">
      <h3>{item.deptId?dept(item.deptId):w.centers.find(c=>c.id===item.centerId)?.name} · {item.period} · {subject(item.subjectId)}</h3>
      {data?<GridTable head={['时间','操作人','操作','总额变动','冻结变动','已用变动','单据 / 说明']} items={data} row={e=><>
        <td>{stamp(e.createdAt)}</td><td>{name(e.actorId)}</td><td>{e.action}</td><td>{delta(e.deltaLimit)}</td>
        <td>{delta(e.deltaFrozen)}</td><td>{delta(e.deltaSpent)}</td>
        <td>{e.document&&w.docs.some(d=>d.id===e.documentId)?<button className="text-link" onClick={()=>{close();open(e.documentId!)}}>{e.document.code}</button>:e.document?.code||e.note}</td>
      </>}/>:<Loading error={error} retry={retry}/>}
    </div>
  </Modal>
}
function Budgets(){
  const {w,tab,has,dept,subject}=useApp()
  const [period,setPeriod]=useState(tab),[q,setQ]=useState(''),[scope,setScope]=useState(''),[policy,setPolicy]=useState('')
  const [editing,edit]=useState<Budget|'new'>(),[ledger,show]=useState<Budget>()
  const writable=has('BUDGET'),canRead=writable||has('REPORT')||has('TEAM')
  const unit=(b:Budget)=>b.deptId?dept(b.deptId):w.centers.find(c=>c.id===b.centerId)?.name||'—'
  const free=(b:Budget)=>b.limit-b.frozen-b.spent
  const filtered=w.budgets.filter(b=>(!period||b.period===period)&&(!scope||!!b.deptId===(scope==='dept'))&&
    (!policy||b.hard===(policy==='hard'))&&[unit(b),subject(b.subjectId)].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  const choices=distinct([...periods(w.today),...w.budgets.map(b=>b.period)])
  const head=['预算归属','核算单位','期间','费用科目','策略','预算总额','已使用','已冻结','可用余额']
  const rows=filtered.map(b=>[b.deptId?'部门':'成本中心',unit(b),b.period,subject(b.subjectId),b.hard?'刚性':'柔性',b.limit/100,b.spent/100,b.frozen/100,free(b)/100])
  return <div className="stack">
    <Heading title="预算管理" sub="提交时冻结，驳回至发起人或撤回时释放，费用核销后计入已使用。">
      <button className="btn" onClick={()=>downloadCSV('预算执行',[head,...rows])}><Download size={16}/>导出 CSV</button>
      {writable&&<button className="btn primary" onClick={()=>edit('new')}><Plus size={16}/>编制预算</button>}
    </Heading>
    <section className="panel">
      <div className="toolbar">
        <Filter value={q} set={setQ} placeholder="部门、成本中心或科目"/>
        <Select aria="预算期间" value={period} set={setPeriod} values={choices} empty="全部期间"/>
        <Select aria="预算归属" value={scope} set={setScope} values={[[ 'dept','部门'],['center','成本中心']]} empty="全部归属"/>
        <Select aria="控制策略" value={policy} set={setPolicy} values={policies} empty="全部策略"/>
      </div>
      <GridTable head={['核算单位','预算期间','费用科目','控制策略','预算总额','已使用','已冻结','可用余额','占用率',...(canRead?['操作']:[])]} items={filtered} row={b=>{
        const used=(b.spent+b.frozen)/b.limit*100
        return <><td><b>{unit(b)}</b><small>{b.deptId?'部门':'成本中心'}</small></td><td>{b.period}</td><td>{subject(b.subjectId)}</td>
          <td><span className={'badge '+(b.hard?'blue':'orange')}>{b.hard?'刚性':'柔性'}</span></td>
          <td>{yuan(b.limit)}</td><td>{yuan(b.spent)}</td><td>{yuan(b.frozen)}</td><td className={'num '+(free(b)<0?'negative':'')}>{yuan(free(b))}</td>
          <td>{used.toFixed(1)}%<div className="meter"><i style={{width:Math.min(100,used)+'%',background:used>=100?'#e56154':used>=80?'#ffa631':undefined}}/></div></td>
          {canRead&&<td><div className="row"><button className="text-link" onClick={()=>show(b)}>流水</button>{writable&&<button className="text-link" onClick={()=>edit(b)}>调整</button>}</div></td>}</>
      }}/>
    </section>
    <small>同一笔费用可能受多个期间、部门、成本中心和科目预算共同控制。占用率按已使用与已冻结之和计算。</small>
    {editing&&<BudgetForm item={editing==='new'?undefined:editing} period={period} close={()=>edit(undefined)}/>}
    {ledger&&<LedgerDialog item={ledger} close={()=>show(undefined)}/>}
  </div>
}

const colors=['#3973f7','#1fbda4','#ffb441','#946ee8','#5bb8fa','#ec7696','#dae3f3']
const axes={subjectId:'科目',deptId:'部门',centerId:'成本中心',authorId:'员工',kind:'单据类型',city:'城市'}
type Axis=keyof typeof axes
function Analysis(){
  const {w,has,dept,subject,name,typeName,open}=useApp()
  const [year,setYear]=useState(w.today.slice(0,4)),[month,setMonth]=useState('')
  const [axis,setAxis]=useState<Axis>('subjectId'),[filters,setFilters]=useState<Partial<Record<Axis,string>>>({})
  const scope=has('REPORT')?'全公司':has('TEAM')?dept(w.me.deptId):'个人'
  const label:Record<Axis,(v:string)=>string>={subjectId:subject,deptId:dept,authorId:name,kind:typeName,city:id=>id||'未填写',centerId:id=>w.centers.find(c=>c.id===id)?.name||'—'}
  const dimensions=Object.keys(axes) as Axis[]
  const years=distinct([w.today.slice(0,4),...w.report.map(r=>r.date.slice(0,4))]).sort().reverse()
  const months=Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0'))
  const annual=w.report.filter(r=>r.date.startsWith(year)&&dimensions.every(k=>!filters[k]||filters[k]===(r[k]||'未填写')))
  const rows=annual.filter(r=>!month||r.date.slice(5,7)===month).sort((a,b)=>b.date.localeCompare(a.date))
  const total=totalOf(rows)
  const count=distinct(rows.map(r=>r.code)).length
  const grouped=new Map<string,number>()
  for(const l of rows)grouped.set(l[axis],(grouped.get(l[axis])||0)+l.amount)
  const ranking=Array.from(grouped,([id,value])=>({id,value,label:label[axis](id)})).sort((a,b)=>b.value-a.value)
  const top=ranking.length<=7?ranking:[...ranking.slice(0,6),{id:'',label:'其余',value:sum(ranking.slice(6),r=>r.value)}]
  const head=['业务日期','单据编号','类型','申请人','部门','成本中心','费用科目','城市','金额（元）']
  const exportRows=rows.map(r=>[r.date,r.code,typeName(r.kind),name(r.authorId),dept(r.deptId),label.centerId(r.centerId),subject(r.subjectId),r.city,r.amount/100])
  const measures=[['费用总额（元）',money(total)],['核销单据（张）',count],['笔均费用（元）',money(count?Math.round(total/count):0)],['报销及付款人数',distinct(rows.map(r=>r.authorId)).length]]
  return <div className="stack">
    <Heading title="费用分析" sub={scope+' · 按业务日期统计已核销的报销与对公付款，金额包含借款抵扣部分。'}>
      <button className="btn" onClick={()=>downloadCSV('费用明细-'+year+month,[head,...exportRows])}><Download size={16}/>导出 CSV</button>
    </Heading>
    <div className="panel toolbar">
      <Select aria="年份" value={year} set={setYear} values={years.map(v=>[v,v+' 年'])}/>
      <Select aria="月份" value={month} set={setMonth} values={months.map(m=>[m,+m+' 月'])} empty="全年"/>
      {dimensions.map(k=><Select key={k} aria={axes[k]} empty={'全部'+axes[k]} value={filters[k]||''} set={v=>setFilters({...filters,[k]:v})}
        values={distinct(w.report.map(r=>r[k]||'未填写')).map(v=>[v,label[k](v)])}/>)}
      <button className="text-link" onClick={()=>{setYear(w.today.slice(0,4));setMonth('');setFilters({})}}>重置筛选</button>
    </div>
    <div className="tiles">{measures.map(([label,value])=><article className="panel" key={label}><small>{label}</small><strong>{value}</strong></article>)}</div>
    <div className="charts">
      <section className="panel"><div className="panel-title"><h2>月度费用趋势</h2><small>{year} 全年 · 元</small></div>
        <Trend labels={months.map(m=>String(+m))} values={months.map(m=>totalOf(annual.filter(r=>r.date.slice(5,7)===m)))}/>
      </section>
      <section className="panel"><div className="panel-title"><h2>费用构成</h2><Select aria="分析维度" value={axis} set={v=>setAxis(v as Axis)} values={Object.entries(axes)}/></div>
        {!rows.length?<Empty/>:<div className="budget-ring">
          <Donut segments={top.map((r,i)=>({value:r.value,color:colors[i]}))} value={String(ranking.length)} label={axes[axis]+'数'}/>
          <div className="legend">{top.map((r,i)=><div key={i}><span title={r.label}><i style={{background:colors[i]}}/><span className="ellipsis">{r.label}</span></span><b>{(r.value/total*100).toFixed(1)}%</b></div>)}</div>
        </div>}
      </section>
    </div>
    <section className="panel">
      <div className="panel-title"><h2>{axes[axis]}排名</h2><small>点击行筛选明细</small></div>
      <GridTable head={['排名',axes[axis],'金额（元）','占比']} limit={6} items={ranking}
        onClick={r=>setFilters({...filters,[axis]:r.id||'未填写'})}
        row={r=><><td>{ranking.indexOf(r)+1}</td><td>{r.label}</td><td className="num">{money(r.value)}</td><td>
          <div className="row"><div className="meter"><i style={{width:(r.value/total*100)+'%'}}/></div>{(r.value/total*100).toFixed(1)}%</div>
        </td></>}/>
    </section>
    <section className="panel">
      <div className="panel-title"><h2>费用明细</h2><small>共 {rows.length} 行</small></div>
      <GridTable head={head} items={rows} row={r=>{
        const doc=w.docs.find(d=>d.code===r.code)
        return <><td>{r.date}</td><td>{doc?<button className="text-link" onClick={()=>open(doc.id)}>{r.code}</button>:r.code}</td>
          <td>{typeName(r.kind)}</td><td>{name(r.authorId)}</td><td>{dept(r.deptId)}</td><td>{label.centerId(r.centerId)}</td><td>{subject(r.subjectId)}</td><td>{r.city||'—'}</td><td className="num">{money(r.amount)}</td></>
      }}/>
    </section>
  </div>
}
export default function Reports(){
  const {page}=useApp()
  return page==='budgets'?<Budgets/>:<Analysis/>
}
