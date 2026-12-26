import {respond,signedIn} from '@/lib/http'
import {ledger} from '@/lib/queries'
export const GET=(_:Request,ctx:{params:Promise<{id:string}>})=>respond(async()=>ledger(await signedIn(),(await ctx.params).id))
