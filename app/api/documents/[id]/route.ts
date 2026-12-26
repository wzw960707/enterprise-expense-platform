import {respond,signedIn} from '@/lib/http'
import {detail} from '@/lib/queries'
export const GET=(_:Request,ctx:{params:Promise<{id:string}>})=>respond(async()=>detail(await signedIn(),(await ctx.params).id))
