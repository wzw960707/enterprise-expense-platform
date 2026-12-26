import {redirect,notFound} from 'next/navigation'
import {current} from '@/lib/http'
import {demoEnabled,demos,workspace} from '@/lib/queries'
import Shell from '@/components/Shell'
import Login from '@/components/Login'
import {pages,type Page} from '@/lib/navigation'
export const dynamic='force-dynamic'
export default async function PageRoot({params}:{params:Promise<{path?:string[]}>}){
  const path=(await params).path?.join('/')||'home'
  if(path==='login')return <Login demos={await demos()}/>
  if(!Object.hasOwn(pages,path))notFound()
  const id=await current()
  if(!id)redirect(demoEnabled()&&path==='home'?'/api/demo':'/login')
  return <Shell initial={await workspace(id)} page={path as Page}/>
}
