import {current,login} from '@/lib/http'
import {demos} from '@/lib/queries'
export async function GET(){
  const demo=(await demos()).find(d=>d.id==='manager')
  if(demo&&!await current())await login({demo:demo.id})
  return new Response(null,{status:303,headers:{Location:demo?'/':'/login','Cache-Control':'no-store'}})
}
