import {respond,signedIn} from '@/lib/http'
import {workspace} from '@/lib/queries'
export const GET=()=>respond(async()=>workspace(await signedIn()))
