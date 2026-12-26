'use client'
import {createContext,useContext,useEffect,useId,useRef,useState,type ReactNode} from 'react'
import {AlertCircle,ChevronLeft,ChevronRight,FileSearch,Search,X} from 'lucide-react'
import {states,type Perm,type Kind} from '@/lib/domain'
import type {Workspace,Detail,Demos} from '@/lib/queries'
import type {Action} from '@/lib/documents'
import type {ConfigAction} from '@/lib/config'
import type {Page} from '@/lib/navigation'
export async function api<T=unknown>(path:string,payload?:unknown,method?:string):Promise<T>{
  const res=await fetch('/api/'+path,{method:method||(payload?'POST':'GET'),headers:{'Content-Type':'application/json'},body:payload?JSON.stringify(payload):undefined,cache:'no-store'})
  const json=await res.json()
  if(!res.ok){
    if(res.status===401&&path!=='auth')location.href='/login'
    throw Error(json.error||'请求失败')
  }
  return json
}
export const message=(e:unknown)=>e instanceof Error?e.message:'网络连接异常'
export type Controls={
  w:Workspace,page:Page,tab:string,go:(p:Page,tab?:string)=>void,has:(p:Perm)=>boolean,
  open:(id:string)=>void,create:(kind:Kind,doc?:Detail)=>void,
  name:(id:string)=>string,dept:(id:string)=>string,typeName:(kind:string)=>string,subject:(id:string|null)=>string,
  reload:()=>Promise<void>,save:(data:Action|ConfigAction,msg:string)=>Promise<void>,notify:(msg:string)=>void,change:()=>void
}
export const AppContext=createContext<Controls|null>(null)
export const useApp=()=>useContext(AppContext)!
export function Modal({title,children,close,width=560,footer}:{title:ReactNode,children:ReactNode,close:()=>void,width?:number,footer?:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null),label=useId()
  useEffect(()=>{
    const e=ref.current!
    e.showModal()
    const old=document.body.style.overflow
    document.body.style.overflow='hidden'
    return ()=>{e.close();document.body.style.overflow=old}
  },[])
  return <dialog ref={ref} aria-labelledby={label} onCancel={e=>{e.preventDefault();close()}} style={{width}}>
    <div className="modal-shell"><div className="modal-head"><h2 id={label}>{title}</h2><button type="button" aria-label="关闭" className="icon" onClick={close}><X size={20}/></button></div>
    <div className="modal-body">{children}</div>{footer&&<div className="modal-foot">{footer}</div>}</div>
  </dialog>
}
export function Alert({children,kind='error'}:{children:ReactNode,kind?:string}){
  return children?<div role="alert" className={'alert '+kind}><AlertCircle size={16}/><div>{children}</div></div>:null
}
export function Empty({children='暂无数据'}:{children?:ReactNode}){
  return <div className="empty"><FileSearch size={33} strokeWidth={1.4}/><span>{children}</span></div>
}
export function Badge({status}:{status:string}){return <span className={'badge '+status}>{states[status]||status}</span>}
export function Avatar({id,size=32}:{id:string,size?:number}){
  const {name}=useApp()
  const colors=['#4579fe','#19aea0','#8962e9','#ed8c3e','#5279c4','#de6f83']
  const c=colors[id.split('').reduce((a,f)=>a+f.charCodeAt(0),0)%colors.length]
  if(id==='manager')return <img className="avatar" width={size} height={size} src="/portrait.svg" alt=""/>
  return <span className="avatar" style={{color:c,background:c+'19',width:size,height:size,fontSize:size*.46}}>{name(id).slice(0,1)}</span>
}
export function Heading({title,sub,children}:{title:string,sub?:string,children?:ReactNode}){
  return <div className="heading"><div><h1>{title}</h1>{sub&&<p>{sub}</p>}</div><div className="row wrap">{children}</div></div>
}
export function Tabs({tabs,value,set}:{tabs:(string|[string,string,number?])[],value:string,set:(tab:string)=>void}){
  return <div className="tabs">{tabs.map(t=>{
    const [id,label,n]=typeof t==='string'?[t,t]:t
    return <button key={id} className={value===id?'selected':''} onClick={()=>set(id)}>{label}{n!==undefined&&<b>{n}</b>}</button>
  })}</div>
}
export function Filter({value,set,placeholder='搜索关键词'}:{value:string,set:(s:string)=>void,placeholder?:string}){
  return <label className="search"><Search size={17}/><input value={value} onChange={e=>set(e.target.value)} placeholder={placeholder}/></label>
}
export function Pager({page,count,set,size=12}:{page:number,count:number,set:(i:number)=>void,size?:number}){
  const max=Math.max(1,Math.ceil(count/size))
  return <div className="pager">共 {count} 条<button className="mini" aria-label="上一页" disabled={page<=1} onClick={()=>set(page-1)}><ChevronLeft size={15}/></button>{page} / {max}<button className="mini" aria-label="下一页" disabled={page>=max} onClick={()=>set(page+1)}><ChevronRight size={15}/></button></div>
}
export function GridTable<T>({head,items,row,onClick,limit=12,className=''}:{head:string[],items:T[],row:(v:T,i:number)=>ReactNode,onClick?:(item:T)=>void,limit?:number,className?:string}){
  const [p,set]=useState(1)
  const page=Math.max(1,Math.min(p,Math.ceil(items.length/limit)))
  return <><div className={'table-wrap '+className}><table><thead><tr>{head.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>
    {items.slice(limit*(page-1),limit*page).map((v,i)=><tr key={i} className={onClick?'click':''} onClick={onClick?()=>onClick(v):undefined}>{row(v,i)}</tr>)}
  </tbody></table>{!items.length&&<Empty/>}</div>{items.length>limit&&<Pager page={page} count={items.length} set={set} size={limit}/>}</>
}
export function FieldBox({label,required,children,full=false}:{label:string,required?:boolean,children:ReactNode,full?:boolean}){
  return <label className={'field '+(full?'full':'')}><span>{label}{required&&<i> *</i>}</span>{children}</label>
}
export function Select({values,value,set,empty,disabled,aria}:{values:(string|[string,string])[],value:string,set:(s:string)=>void,empty?:string,disabled?:boolean,aria?:string}){
  return <select aria-label={aria} disabled={disabled} value={value} onChange={e=>set(e.target.value)}>{empty!==undefined&&<option value="">{empty}</option>}{values.map(v=>{
    const [id,label]=typeof v==='string'?[v,v]:v
    return <option key={id} value={id}>{label}</option>
  })}</select>
}
export function Toggle({label,on,set}:{label:string,on:boolean,set:(v:boolean)=>void}){
  return <label className="toggle"><input type="checkbox" checked={on} onChange={e=>set(e.target.checked)}/>{label}</label>
}
export function DemoChoices({demos,selected}:{demos:Demos,selected?:string}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false)
  async function choose(demo:string){
    setBusy(true)
    try{await api('auth',{demo});location.href='/'}catch(e){setError(message(e));setBusy(false)}
  }
  return <><div className="demo-grid">{demos.map(d=><button key={d.id} className={d.id===selected?'current':''} disabled={busy} onClick={()=>choose(d.id)}>
    <span>{d.name.slice(0,1)}</span><div><b>{d.role}</b><small>{d.name}</small></div>
  </button>)}</div><Alert>{error}</Alert></>
}
export function downloadCSV(name:string,rows:(string|number)[][]){
  const text=rows.map(row=>row.map(n=>{
    const s=typeof n==='string'&&/^[=+@\-\t\r]/.test(n)?"'"+n:String(n)
    return '"'+s.replaceAll('"','""')+'"'
  }).join(',')).join('\r\n')
  const href=URL.createObjectURL(new Blob(['\ufeff'+text],{type:'text/csv;charset=utf-8;'}))
  const a=document.createElement('a')
  a.download=name+'.csv';a.href=href;a.click();setTimeout(()=>URL.revokeObjectURL(href),2000)
}

// Keep responses tied to the request that created them when switching details or filters.
export function useResource<T>(path:string){
  const [result,set]=useState<{path:string,data?:T,error?:string}>()
  const [revision,refresh]=useState(0)
  useEffect(()=>{
    let active=true
    api<T>(path).then(data=>{if(active)set({path,data})})
      .catch(error=>{if(active)set({path,error:message(error)})})
    return ()=>{active=false}
  },[path,revision])
  return {...(result?.path===path?result:{}),retry:()=>{set(undefined);refresh(n=>n+1)}}
}
export function Loading({error,retry}:{error?:string,retry:()=>void}){
  return <div className="empty" role="status">{error?<><Alert>{error}</Alert><button className="btn" onClick={retry}>重新加载</button></>:'加载中…'}</div>
}
export function ConfigDialog({title,close,children,build,width=600}:{
  title:string,close:()=>void,children:ReactNode,build:()=>ConfigAction,width?:number
}){
  const {save}=useApp()
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  const id=useId()
  return <Modal width={width} title={title} close={()=>{if(!busy)close()}} footer={<>
    <Alert>{error}</Alert>
    <button className="btn" disabled={busy} onClick={close}>取消</button>
    <button className="btn primary" form={id} disabled={busy}>{busy?'保存中…':'保存'}</button>
  </>}>
    <form id={id} onSubmit={async e=>{
      e.preventDefault()
      if(busy)return
      setBusy(true)
      try{await save(build(),'配置已保存');close()}
      catch(e){setError(message(e));setBusy(false)}
    }}><fieldset disabled={busy} className="stack">{children}</fieldset></form>
  </Modal>
}
export const decimal=(cents:number)=>(cents/100).toFixed(2)
export function MoneyInput({value,set,aria,required=false,placeholder='0.00',disabled=false}:{
  value:string,set:(s:string)=>void,aria?:string,required?:boolean,placeholder?:string,disabled?:boolean
}){
  return <input type="text" aria-label={aria} inputMode="decimal" placeholder={placeholder}
    pattern="[0-9]+([.][0-9]{1,2})?" title="请填写非负金额，最多两位小数" required={required}
    disabled={disabled} maxLength={16} value={value} onChange={e=>set(e.target.value)}/>
}
export function FormField({label,value,set,type='text',required=true,placeholder,maxLength=80,full=false}:{
  label:string,value:string,set:(s:string)=>void,type?:string,required?:boolean,placeholder?:string,maxLength?:number,full?:boolean
}){
  return <FieldBox label={label} required={required} full={full}>
    <input type={type} required={required} value={value} placeholder={placeholder} maxLength={maxLength}
      onChange={e=>set(e.target.value)} autoComplete={type==='password'?'new-password':'off'}/>
  </FieldBox>
}
