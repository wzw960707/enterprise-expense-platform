'use client'
import {useEffect,useState} from 'react'
import {ArrowRight,ChevronRight,CircleDollarSign,ClipboardCheck,Clock3,FilePenLine,Settings2,Sun,TriangleAlert} from 'lucide-react'
import {kinds,day,periods,money,stamp,sum,yuan,type Kind} from '@/lib/domain'
import {Avatar,Badge,Empty,GridTable,Modal,Select,Tabs,Toggle,useApp} from './ui'
import {TypeIcon} from './art'
export function Donut({segments,label,value}:{segments:{value:number,color:string}[],label:string,value:string}){
  const total=sum(segments,s=>s.value)
  let pos=0
  return <div className="donut"><svg viewBox="0 0 140 140">
    <circle cx="70" cy="70" r="59" fill="none" stroke="#eef2fa" strokeWidth="17"/>
    {total>0&&segments.map((s,i)=>{
      const part=s.value/total*100
      const before=pos
      pos+=part
      return !part?null:<circle key={i} cx="70" cy="70" r="59" fill="none" stroke={s.color} strokeWidth="17" pathLength="100" strokeDasharray={Math.max(.01,part-(part===100?0:.55))+' 100'} strokeDashoffset={-before} transform="rotate(-90 70 70)"/>
    })}</svg><div><strong>{value}</strong><small>{label}</small></div></div>
}
function BudgetSummary(){
  const {go,w,dept}=useApp()
  const [range,setRange]=useState('0')
  const period=periods(w.today)[+range]
  const b=w.budgets.find(b=>b.deptId===w.me.deptId&&!b.subjectId&&b.period===period)
  const sections=b?[
    {value:b.spent,color:'#366df9',label:'已使用'},
    {value:b.frozen,color:'#ffaf42',label:'已冻结'},
    {value:b.limit-b.frozen-b.spent,color:'#e1eaff',label:'可用余额'}
  ]:[]
  return <section className="panel budget-summary">
    <div className="panel-title"><h2>部门预算</h2><Select aria="预算期间" values={[['0','本年度'],['1','本季度'],['2','本月']]} value={range} set={setRange}/></div>
    {b?<><div className="budget-name">{dept(w.me.deptId)}预算总额（元）</div><strong className="budget-limit">{money(b.limit)}</strong>
    <div className="budget-ring"><Donut segments={sections.map(s=>({...s,value:Math.max(0,s.value)}))} label="执行率" value={(b.spent/b.limit*100).toFixed(1)+'%'}/>
    <div className="legend">{sections.map(s=><div key={s.label}><span><i style={{background:s.color}}/>{s.label}</span><b>{money(s.value)}</b></div>)}</div></div></>:<Empty>本期间暂未编制部门总预算</Empty>}
    <button className="budget-more" onClick={()=>go('budgets',period)}>查看预算详情 <ChevronRight size={15}/></button>
  </section>
}
function Quick(){
  const {w,create,typeName}=useApp()
  const [custom,setCustom]=useState(false),[shown,setShown]=useState<Kind[]>([...kinds]),[picks,setPicks]=useState(shown)
  const key='yunfan.quick.'+w.me.id
  useEffect(()=>{const saved=localStorage.getItem(key);if(saved)setShown(JSON.parse(saved))},[key])
  const available=kinds.filter(k=>w.templates.find(t=>t.kind===k)?.enabled)
  return <section className="panel quick">
    <div className="panel-title"><h2>快捷发起</h2><button className="text-link muted" onClick={()=>{setPicks(shown);setCustom(true)}}><Settings2 size={15}/>自定义</button></div>
    <div className="quick-items">{available.filter(k=>shown.includes(k)).map(k=><button key={k} onClick={()=>create(k)}><TypeIcon kind={k} large/><span>{typeName(k)}</span></button>)}</div>
    {!available.some(k=>shown.includes(k))&&<p className="muted">暂无快捷单据</p>}
    {custom&&<Modal title="自定义快捷发起" close={()=>setCustom(false)} footer={<><button className="btn" onClick={()=>setPicks([...available])}>全部选择</button><button className="btn primary" disabled={!picks.length} onClick={()=>{localStorage.setItem(key,JSON.stringify(picks));setShown(picks);setCustom(false)}}>保存设置</button></>}>
      <div className="form-grid">{available.map(k=><Toggle key={k} label={typeName(k)} on={picks.includes(k)} set={on=>setPicks(on?[...picks,k]:picks.filter(v=>v!==k))}/>)}</div>
    </Modal>}
  </section>
}
function Recent(){
  const {w,open,go,name,typeName,has}=useApp()
  const [tab,setTab]=useState(has('APPROVE')?'pending':'mine')
  const pending=w.docs.filter(d=>d.pending),mine=tab==='mine'
  const records=(mine?w.docs.filter(d=>d.authorId===w.userId):tab==='cc'?w.docs.filter(d=>d.copied):pending).slice(0,6)
  return <section className="panel recent">
    <div className="panel-title"><Tabs value={tab} set={setTab} tabs={[['pending','待我审批',pending.length],['mine','我的单据'],['cc','抄送我的']]}/>
    <button className="text-link muted" onClick={()=>go(mine?'documents':'approvals',mine?'':tab)}>查看全部<ChevronRight size={15}/></button></div>
    <GridTable head={['单据信息',mine?'状态':'申请人','金额（元）','提交时间','操作']} items={records} onClick={d=>open(d.id)} row={d=><>
      <td><div className="doc-cell"><TypeIcon kind={d.kind}/><div><b title={d.title}>{d.title}</b><small>{typeName(d.kind)}{d.risks.length>0&&<span className="risk-label" title={d.risks.join('，')}><TriangleAlert size={12}/>风险</span>}</small></div></div></td>
      <td>{mine?<Badge status={d.status}/>:<div className="row person"><Avatar id={d.authorId} size={26}/>{name(d.authorId)}</div>}</td>
      <td className="num">{money(d.total)}</td><td className="muted">{d.submittedAt?stamp(d.submittedAt).slice(5):'—'}</td>
      <td><button className="text-link">{d.pending?'审批':'查看'}</button></td>
    </>}/>
  </section>
}
export function Trend({values,labels}:{values:number[],labels:string[]}){
  const highest=Math.max(...values,1)
  const top=Math.ceil(highest/(10**Math.floor(Math.log10(highest))))*10**Math.floor(Math.log10(highest))
  const pts=values.map((v,i)=>[i*600/(values.length-1),120-(v/top*108)])
  const path=pts.map(([x,y],i)=>{
    if(!i)return 'M'+x+' '+y
    const [lastX,lastY]=pts[i-1],mid=(lastX+x)/2
    return 'C'+mid+' '+lastY+' '+mid+' '+y+' '+x+' '+y
  }).join(' ')
  return <div className="trend"><div className="y-axis">{[1,.5,0].map(n=><span key={n}>{money(top*n,0)}</span>)}</div><div className="plot">
    <svg viewBox="-3 0 606 126" preserveAspectRatio="none">
      <defs><linearGradient id="area" x2="0" y2="1"><stop stopColor="#4381ff" stopOpacity=".25"/><stop offset="1" stopColor="#4586ff" stopOpacity="0"/></linearGradient></defs>
      {[12,66,120].map(y=><path key={y} d={'M0 '+y+'h600'} stroke="#e4eaf3" strokeDasharray="4 3"/>)}
      <path d={path+'L600 120H0Z'} fill="url(#area)"/><path d={path} stroke="#3473ff" fill="none" strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>
    </svg>{pts.map(([x,y],i)=><span key={i} className="plot-point" style={{left:(x+3)/606*100+'%',top:y/126*100+'%'}} data-value={yuan(values[i])}/>)}
    <div className="x-axis">{labels.map(label=><span key={label}>{label}</span>)}</div></div></div>
}
export default function Home(){
  const {w,go,has}=useApp()
  const [time,setTime]=useState<number|null>(null)
  useEffect(()=>setTime((new Date().getUTCHours()+8)%24),[])
  const greeting=time===null?'你好':time<6?'夜深了':time<12?'上午好':time<14?'中午好':time<18?'下午好':'晚上好'
  const mine=w.docs.filter(d=>d.authorId===w.userId)
  const cards=[
    {label:'待我审批',n:w.docs.filter(d=>d.pending).length,Icon:ClipboardCheck,color:'blue',click:()=>go('approvals','pending')},
    {label:'审批中',n:mine.filter(d=>d.status==='SUBMITTED').length,Icon:Clock3,color:'orange',click:()=>go('documents','SUBMITTED')},
    {label:'待付款',n:mine.filter(d=>d.status==='PAYABLE').length,Icon:CircleDollarSign,color:'green',click:()=>go('documents','PAYABLE')},
    {label:'草稿箱',n:mine.filter(d=>d.status==='DRAFT').length,Icon:FilePenLine,color:'purple',click:()=>go('documents','DRAFT')}
  ]
  const months=Array.from({length:6},(_,i)=>day(new Date(Date.UTC(+w.today.slice(0,4),+w.today.slice(5,7)-6+i,1))).slice(0,7))
  return <div className="home">
    <section className="hero">
      <div className="hello"><h1>{greeting}，{w.me.name}</h1><Sun size={24} color="#f9a426" fill="#ffc342"/><span>{new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(new Date(w.today))}</span></div>
      <div className="metrics">{cards.map(({label,n,Icon,color,click})=><button key={label} onClick={click}><span className={'metric-icon '+color}><Icon size={23}/></span><span className="stat"><small>{label}</small><strong>{n}</strong></span></button>)}</div>
    </section>
    {has('CREATE')&&<Quick/>}
    <div className="dash-grid"><Recent/><div className="dash-right"><BudgetSummary/>
      <section className="panel trend-card"><div className="panel-title"><h2>费用趋势</h2><button className="text-link muted" onClick={()=>go('reports')}>近半年<ArrowRight size={14}/></button></div>
        <Trend labels={months.map(m=>+m.slice(5)+'月')} values={months.map(m=>sum(w.report.filter(l=>l.date.startsWith(m)),l=>l.amount))}/>
      </section>
    </div></div>
  </div>
}
