import {PrismaClient,Prisma} from '@prisma/client'
import {can, type Perm} from './domain'

const root=globalThis as unknown as {db?:PrismaClient}
export const db=root.db??new PrismaClient({transactionOptions:{maxWait:10000,timeout:15000}})
if(process.env.NODE_ENV!=='production')root.db=db
export type Tx=Prisma.TransactionClient
export class DomainError extends Error{
  constructor(message:string,readonly status=400){super(message)}
}
export function ensure(condition:unknown,message:string,status=400):asserts condition{
  if(!condition)throw new DomainError(message,status)
}
export async function actor(tx:Tx,id:string){
  const u=await tx.user.findUnique({where:{id},include:{roles:true}})
  ensure(u?.active,'登录已失效，请重新登录',401)
  return u
}
export type Actor=Awaited<ReturnType<typeof actor>>
export function requirePerm(u:Actor,p:Perm){
  ensure(can(u.roles,p),'当前身份无此操作权限',403)
}
export function audit(tx:Tx,actorId:string,action:string,target:string,detail='',documentId?:string){
  return tx.audit.create({data:{actorId,action,target,detail,documentId}})
}
