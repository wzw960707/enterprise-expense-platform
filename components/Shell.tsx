'use client'
import {useEffect,useRef,useState} from 'react'
import {ArrowLeftRight,Bell,BookOpenCheck,Building2,ChartNoAxesCombined,ChartPie,Check,ChevronDown,ChevronRight,CircleHelp,ClipboardCheck,FileClock,Files,FileSliders,GitPullRequest,Landmark,LayoutGrid,LogOut,Menu,Network,PanelLeft,Plus,ReceiptText,Settings2,ShieldCheck,Wallet,X} from 'lucide-react'
import {can,kinds,type Kind,type Perm} from '@/lib/domain'
import {access,pages,type Page} from '@/lib/navigation'
import type {Workspace,Detail} from '@/lib/queries'
import {AppContext,Avatar,DemoChoices,Modal,api,message,type Controls} from './ui'
import {Brand,TypeIcon} from './art'
import Home from './Home'
import Records from './Records'
import Reports from './Reports'
import Admin from './Admin'
import Editor from './Editor'
import Viewer from './Viewer'
const icons={home:LayoutGrid,documents:Files,approvals:ClipboardCheck,invoices:ReceiptText,loans:Wallet,review:BookOpenCheck,payments:Landmark,budgets:ChartPie,reports:ChartNoAxesCombined,organization:Network,standards:Settings2,templates:FileSliders,workflows:GitPullRequest,audit:FileClock}
const groups:[string,Page[]][]=[['工作空间',['home','documents','approvals','invoices','loans']],['财务管理',['review','payments','budgets','reports']],['系统管理',['organization','standards','templates','workflows','audit']]]
type Popup='account'|'demo'|'new'|'help'|'admin'|'notifications'|null
export default function Shell({initial,page:initialPage}:{initial:Workspace,page:Page}){
  const [w,setW]=useState(initial),[page,setPage]=useState(initialPage),[tab,setTab]=useState('')
  const [popup,setPopup]=useState<Popup>(null),[mobile,setMobile]=useState(false),[collapsed,setCollapsed]=useState(false)
  const [docId,view]=useState(''),[editing,edit]=useState<{kind:Kind,doc?:Detail}|null>(null)
  const [toast,notify]=useState(''),[loading,setLoading]=useState(false)
  const me=w.me,has=(p:Perm)=>can(me.roles,p)
  const allowed=(key:Page)=>!access[key]||has(access[key]!)
  const pending=w.docs.filter(d=>d.pending),unpaid=w.docs.filter(d=>d.status==='PAYABLE')
  const notices=w.docs.filter(d=>d.pending||d.authorId===me.id&&d.status==='RETURNED'||has('PAY')&&d.status==='PAYABLE')
  const panel=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(toast){const id=setTimeout(()=>notify(''),3000);return ()=>clearTimeout(id)}},[toast])
  useEffect(()=>{
    function onBack(){setPage(location.pathname.slice(1) as Page||'home');setTab('');view('');edit(null);setPopup(null)}
    function onDown(e:MouseEvent){if(!panel.current?.contains(e.target as Node))setPopup(p=>p==='account'||p==='notifications'?null:p)}
    function onKey(e:KeyboardEvent){if(e.key==='Escape'){setMobile(false);setPopup(p=>p==='account'||p==='notifications'?null:p)}}
    window.addEventListener('popstate',onBack);window.addEventListener('click',onDown);window.addEventListener('keydown',onKey)
    return ()=>{window.removeEventListener('popstate',onBack);window.removeEventListener('click',onDown);window.removeEventListener('keydown',onKey)}
  },[])
  const reload=async()=>{
    const data=await api<Workspace>('workspace')
    if(data.userId!==w.userId){location.href='/';return}
    setW(data)
  }
  const go=(p:Page,t='')=>{
    setPage(p);setTab(t);setMobile(false);setPopup(null);view('');edit(null)
    window.history.pushState(null,'',p==='home'?'/':'/'+p)
    window.scrollTo(0,0)
    reload().catch(e=>notify(message(e)))
  }
  const open=(id:string)=>{setPopup(null);view(id)}
  const create=(kind:Kind,doc?:Detail)=>{setPopup(null);view('');edit({kind,doc})}
  const save=async(data:unknown,msg:string)=>{
    await api('action',data)
    await reload()
    notify(msg)
  }
  const change=()=>{setMobile(false);setPopup('demo')}
  const ctx:Controls={w,page,tab,go,has,open,create,reload,save,notify,change,
    name:id=>w.people.find(v=>v.id===id)?.name||'—',dept:id=>w.departments.find(v=>v.id===id)?.name||'—',
    subject:id=>w.subjects.find(v=>v.id===id)?.name||'全部科目',typeName:k=>w.templates.find(v=>v.kind===k)?.name||k}
  const main=!allowed(page)?<section className="panel empty"><ShieldCheck/>当前身份没有访问权限{w.demo.length>0&&<button className="btn" onClick={change}>切换身份</button>}</section>:
    page==='home'?<Home/>:groups[2][1].includes(page)?<Admin/>:['budgets','reports'].includes(page)?<Reports/>:<Records/>
  const modal={demo:'切换演示身份',new:'新建单据',help:'使用帮助',admin:'系统管理'}
  const close=()=>setPopup(null)
  return <AppContext.Provider value={ctx}><div className={'app '+(collapsed?'collapsed ':'')+(mobile?'mobile-open':'')}>
    {mobile&&<button aria-label="收起导航" className="scrim" onClick={()=>setMobile(false)}/>}
    <aside className="sidebar">
      <button className="side-brand" onClick={()=>go('home')}><Brand/></button>
      <nav>{groups.map(([label,items],i)=>{
        const visible=items.filter(allowed)
        const demoAdmin=i===2&&!visible.length&&w.demo.length>0
        if(!visible.length&&!demoAdmin)return null
        return <div className="group" key={label}><h4>{label}</h4>
          {visible.map(item=>{
            const Icon=icons[item],count=item==='approvals'?pending.length:item==='payments'?unpaid.length:0
            return <button title={pages[item]} className={'nav '+(page===item?'active':'')} key={item} onClick={()=>go(item)}>
              <Icon size={19}/><span>{pages[item]}</span>{count>0&&<b>{count}</b>}</button>
          })}
          {demoAdmin&&<button className="nav" title="管理后台" onClick={()=>{setMobile(false);setPopup('admin')}}><Settings2 size={19}/><span>管理后台</span><ChevronRight size={15}/></button>}
        </div>
      })}</nav>
      <div className="side-foot"><button className="nav" onClick={()=>{setMobile(false);setPopup('help')}} title="使用帮助"><CircleHelp size={18}/><span>使用帮助</span></button>
      <div className="company"><span><Building2 size={19}/></span><div><b>{w.departments.find(d=>!d.parentId)?.name}</b><small>{ctx.dept(me.deptId)}</small></div></div></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="row">
        <button className="icon collapse" aria-label="收放侧栏" onClick={()=>setCollapsed(!collapsed)}><PanelLeft size={19}/></button>
        <button className="icon burger" aria-label="导航" onClick={()=>setMobile(!mobile)}>{mobile?<X/>:<Menu size={20}/>}</button>
        <i className="separator"/><h2>{pages[page]}</h2></div>
        <div className="tools" ref={panel}>
          {has('CREATE')&&<button className="btn primary new-btn" onClick={()=>setPopup('new')}><Plus size={17} strokeWidth={2.4}/><span>新建单据</span></button>}
          {!!w.demo.length&&<button className="btn demo-btn" title="切换身份" onClick={change}><ArrowLeftRight size={16}/><span>切换身份</span></button>}
          <button className="icon bell" aria-label="消息通知" onClick={()=>setPopup(popup==='notifications'?null:'notifications')}><Bell size={20}/>{notices.length>0&&<i/>}</button>
          <i className="separator"/><button className="account" onClick={()=>setPopup(popup==='account'?null:'account')}>
          <Avatar id={me.id} size={36}/><span><b>{me.name}</b><small>{me.roles.map(r=>r.name).join(' · ')}</small></span><ChevronDown size={15}/></button>
          {popup==='account'&&<section className="popover"><b>{me.name} · {me.grade}</b><small>{me.email}</small><small>{ctx.dept(me.deptId)} · {me.roles[0]?.name}</small><hr/>
          {!!w.demo.length&&<button onClick={change}><ArrowLeftRight size={16}/>切换身份</button>}
          <button disabled={loading} onClick={async()=>{setLoading(true);try{await api('auth',undefined,'DELETE');location.href='/login'}catch(e){notify(message(e));setLoading(false)}}}><LogOut size={16}/>退出登录</button></section>}
          {popup==='notifications'&&<section className="popover notices"><h3>待处理消息</h3>{!notices.length&&<p>暂无待处理消息</p>}{notices.map(d=><button key={d.id} onClick={()=>open(d.id)}><small>{d.pending?'待审批':d.status==='RETURNED'?'已驳回':'待付款'}</small>{d.title}</button>)}</section>}
        </div>
      </header>
      <main className="content" key={page+tab}>{main}</main>
    </div></div>
    {popup&&popup!=='account'&&popup!=='notifications'&&<Modal title={modal[popup]} close={close}>
      {popup==='demo'?<DemoChoices demos={w.demo} selected={me.id}/>:popup==='admin'?<div className="stack">
        <p>组织、费用标准、单据模板、审批流程和审计日志由系统管理员维护。切换身份后即可进入管理后台。</p>
        <DemoChoices demos={w.demo.filter(d=>d.id==='admin')}/></div>:popup==='help'?<div className="stack help">
        <h3>申请与报销</h3><p>从工作台新建单据，填写费用和发票明细。提交后可在「我的单据」查看进度、撤回或修改已驳回的单据。事前申请获批后可关联报销，或在详情中关闭并释放预算。</p>
        <h3>审批与付款</h3><p>审批人在「审批中心」处理待办。加签人也须同意才能进入下一节点。出纳完成实际收付款后录入交易参考号，系统会生成流水并结转预算、冲销借款。</p>
        {!!w.demo.length&&<><h3>演示环境</h3><p>通过顶部「切换身份」体验六个角色。使用系统管理员身份可以编辑组织、单据和审批规则。演示数据会持久保存。</p></>}
      </div>:<div className="new-grid">{kinds.filter(k=>w.templates.some(t=>t.kind===k&&t.enabled)).map(k=><button key={k} onClick={()=>create(k)}><TypeIcon kind={k} large/>{ctx.typeName(k)}</button>)}</div>}
    </Modal>}
    {docId&&<Viewer id={docId} close={()=>view('')}/>}
    {editing&&<Editor {...editing} close={()=>edit(null)}/>}
    {toast&&<div className="toast"><Check size={17}/>{toast}</div>}
  </AppContext.Provider>
}
