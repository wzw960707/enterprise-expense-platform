'use client'
import {useState} from 'react'
import {LockKeyhole,Mail} from 'lucide-react'
import type {Demos} from '@/lib/queries'
import {api,Alert,DemoChoices,message} from './ui'
import {Brand} from './art'
export default function Login({demos}:{demos:Demos}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false)
  return <main className="login"><aside><Brand/><div><h1>企业费用管理中心</h1><p>从费用申请到付款核销，随时掌握预算执行情况。</p></div></aside>
    <article className="panel"><Brand/><h1>登录云帆费控</h1>
      <form className="stack" onSubmit={async e=>{
        e.preventDefault();setBusy(true)
        try{await api('auth',Object.fromEntries(new FormData(e.currentTarget)));location.href='/'}catch(e){setError(message(e));setBusy(false)}
      }}>
        <label className="search"><Mail size={18}/><input aria-label="工作邮箱" name="email" type="email" placeholder="工作邮箱" autoComplete="username" required/></label>
        <label className="search"><LockKeyhole size={18}/><input aria-label="密码" name="password" type="password" placeholder="密码" autoComplete="current-password" required/></label>
        <Alert>{error}</Alert><button disabled={busy} className="btn primary">{busy?'登录中…':'登录'}</button>
      </form>
      {!!demos.length&&<><div className="divider">演示环境 · 一键登录</div><DemoChoices demos={demos}/></>}
    </article></main>
}
