import {respond,body,login,logout} from '@/lib/http'
export const POST=(req:Request)=>respond(async()=>login(await body(req)))
export const DELETE=()=>respond(async()=>{await logout();return {ok:true}})
