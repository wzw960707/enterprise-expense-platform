import {respond,signedIn} from '@/lib/http'
import {logs} from '@/lib/queries'
export const GET=(req:Request)=>respond(async()=>{
  const q=new URL(req.url).searchParams
  return logs(await signedIn(),(q.get('q')||'').slice(0,80),Math.min(100000,Math.max(1,parseInt(q.get('page')||'1')||1)))
})
