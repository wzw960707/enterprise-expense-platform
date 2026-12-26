import {respond,body,signedIn} from '@/lib/http'
import {runAction} from '@/lib/documents'
import {configure} from '@/lib/config'
export const POST=(req:Request)=>respond(async()=>{
  const id=await signedIn()
  const input=await body(req)
  return input?.op==='config'?configure(id,input):runAction(id,input)
})
