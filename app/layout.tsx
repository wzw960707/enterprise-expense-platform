import type { Metadata } from 'next'
import './globals.css'
export const metadata: Metadata = {title:'云帆费控 · 企业费控平台',description:'企业费用申请、审批、报销与预算管理平台'}
export default function Layout({children}:{children:React.ReactNode}){
  return <html lang="zh-CN"><body>{children}</body></html>
}
