import {cookies} from 'next/headers'
import {Prisma} from '@prisma/client'
import {z} from 'zod'
import {randomBytes,createHash} from 'node:crypto'
import bcrypt from 'bcryptjs'
import {db,DomainError,ensure,audit} from './db'
import {demoEnabled} from './queries'

const cookieName='yunfan-session'
const digest=(token:string)=>createHash('sha256').update(token).digest('hex')
export async function current(){
  const raw=(await cookies()).get(cookieName)?.value
  if(!raw)return null
  const session=await db.session.findUnique({where:{id:digest(raw)},include:{user:{select:{active:true}}}})
  return session?.user.active&&session.expires>new Date()?session.userId:null
}
export async function signedIn(){
  const id=await current()
  ensure(id,'请先登录',401)
  return id
}
export async function logout(){
  const jar=await cookies()
  const raw=jar.get(cookieName)?.value
  if(raw)await db.session.deleteMany({where:{id:digest(raw)}})
  jar.delete(cookieName)
}
const authSchema=z.union([z.object({demo:z.string().min(1).max(80)}),z.object({email:z.email().toLowerCase(),password:z.string().min(1).max(72)})])
const failures=new Map<string,{n:number,until:number}>()
export async function login(input:unknown){
  const a=authSchema.parse(input)
  let userId:string
  if('demo' in a){
    ensure(demoEnabled(),'演示登录已关闭',403)
    const u=await db.user.findFirst({where:{id:a.demo,demo:true,active:true}})
    ensure(u,'演示账号不可用',403)
    userId=u.id
  }else{
    const limit=failures.get(a.email)
    ensure(!limit||limit.until<=Date.now()||limit.n<8,'尝试次数过多，稍后再试',429)
    const u=await db.user.findUnique({where:{email:a.email}})
    const ok=await bcrypt.compare(a.password,u?.hash||'$2b$12$Wz2U1F/r9MQT8X5xT2JZ8.4LxFkA1ZJLlDSBGIlZ92Ecdh7lzIeca')
    if(!u?.active||!ok){
      if(failures.size>10000)failures.clear()
      failures.set(a.email,limit&&limit.until>Date.now()?{...limit,n:limit.n+1}:{n:1,until:Date.now()+600000})
      throw new DomainError('账号或密码错误',401)
    }
    failures.delete(a.email)
    userId=u.id
  }
  const raw=randomBytes(32).toString('hex')
  const expires=new Date(Date.now()+12*3600000)
  await logout()
  await db.$transaction(async tx=>{
    await tx.session.deleteMany({where:{expires:{lte:new Date()}}})
    await tx.session.create({data:{id:digest(raw),userId,expires}})
    await audit(tx,userId,'登录系统','账户','demo' in a?'演示登录':'密码登录')
  })
  ;(await cookies()).set(cookieName,raw,{expires,httpOnly:true,sameSite:'lax',secure:process.env.COOKIE_SECURE==='true',path:'/'})
  return {userId}
}
export async function body(req:Request){
  const origin=req.headers.get('origin')
  ensure(!origin||new URL(origin).host===(req.headers.get('x-forwarded-host')||req.headers.get('host')),'请求来源不匹配',403)
  ensure(req.headers.get('content-type')?.split(';')[0]==='application/json','需要 JSON 请求')
  const text=await req.text()
  ensure(text.length<=256000,'请求过大',413)
  return JSON.parse(text)
}
export async function respond(fn:()=>Promise<unknown>){
  try{
    return Response.json(await fn(),{headers:{'Cache-Control':'private, no-store'}})
  }catch(e){
    let status=400,error='请求参数无效'
    if(e instanceof DomainError){error=e.message;status=e.status}
    else if(e instanceof z.ZodError){const i=e.issues[0];error=i.path.join('.')+' '+i.message}
    else if(e instanceof Prisma.PrismaClientKnownRequestError){
      status=409
      error=({P2002:'编号、名称或记录已存在，请检查重复数据',P2003:'关联数据不存在',P2025:'记录不存在或已被修改，请刷新',P2034:'并发冲突，请刷新重试'} as Record<string,string>)[e.code]||'写入未完成，请刷新后重试'
      if(e.code!=='P2002')console.error(e.code)
    }else if(!(e instanceof SyntaxError)){console.error(e);error='服务异常，请稍后再试';status=500}
    return Response.json({error},{status})
  }
}
