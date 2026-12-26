import {Plane,Wallet,ReceiptText,Files,FileCheck2,HandCoins,Building2,CornerDownLeft} from 'lucide-react'
import type {Kind} from '@/lib/domain'
export function Brand(){return <div className="brand"><img src="/icon.svg" alt=""/><strong>云帆费控</strong></div>}
export const typeIcons={TRIP:Plane,REQUEST:FileCheck2,TRAVEL:Files,DAILY:ReceiptText,LOAN:HandCoins,CORP:Building2,REPAY:CornerDownLeft}
export const tones={
  TRIP:['#3673ff','#84c0ff'],REQUEST:['#7756f2','#bc9dff'],TRAVEL:['#00a99d','#5be2cb'],DAILY:['#ff8628','#ffca59'],LOAN:['#4075f5','#77cfff'],CORP:['#6852ea','#ad9aff'],REPAY:['#00a877','#65e4a2']
}
export function TypeIcon({kind,large=false}:{kind:string,large?:boolean}){
  const [a,b]=tones[kind as Kind]||tones.TRIP
  const Icon=typeIcons[kind as Kind]||Wallet
  if(!large)return <span className="type-icon" style={{background:a+'15',color:a}}><Icon size={18} strokeWidth={2}/></span>
  const key='g'+kind
  const fill='url(#'+key+')'
  const shape={
    TRIP:<><rect x="5" y="7" width="34" height="34" rx="10" fill={b} transform="rotate(-11 22 24)"/><rect x="9" y="10" width="34" height="33" rx="10" fill={fill}/><path d="m14 25 6-1 6-6q8-7 9-3t-5 8l3 10-3 2-5-8-5 4-1 4-2 1-2-5-4-4Z" fill="#fff" transform="translate(2 1) scale(.98)"/></>,
    REQUEST:<><rect x="6" y="6" width="30" height="36" rx="6" fill={b} transform="rotate(-10 21 24)"/><rect x="11" y="7" width="30" height="36" rx="6" fill={fill}/><path d="M18 17h16m-16 6h9m-9 8 4 4 9-9" stroke="white" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round"/></>,
    TRAVEL:<><rect x="14" y="4" width="20" height="13" rx="4" stroke={b} fill="none" strokeWidth="4"/><rect x="5" y="11" width="38" height="30" rx="7" fill={fill}/><path fill="#fff" opacity=".73" d="M12 11h4v30h-4zm20 0h4v30h-4z"/><path fill="white" d="m20 21 4 4 4-4 2 1-4 4h3v2h-4v2h4v2h-4v3h-2v-3h-4v-2h4v-2h-4v-2h3l-4-4Z" transform="translate(0 -2)"/></>,
    DAILY:<><rect x="6" y="6" width="31" height="34" rx="6" fill={b} transform="rotate(-12 22 24)"/><path fill={fill} d="M10 10q0-4 5-4h21q5 0 5 5v32l-5-3-5 3-5-3-5 3-5-3-6 3Z"/><path d="m21 14 5 6 5-6m-10 7h10m-5 0v7m-5-3h10m-13 8h16" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none"/></>,
    LOAN:<><rect x="5" y="9" width="34" height="29" rx="6" fill={b} transform="rotate(-12 22 24)"/><rect x="4" y="13" width="39" height="28" rx="7" fill={fill}/><rect x="27" y="21" width="18" height="13" rx="4" fill="#fff"/><circle cx="33" cy="27.5" r="2.5" fill={a}/></>,
    CORP:<><rect x="25" y="15" width="18" height="27" rx="4" fill={b}/><path d="M6 42V14q0-3 4-4l16-6q5-2 5 4v34Z" fill={fill}/><path d="M13 18h2m7-3h2M13 25h2m7-3h2m-11 10h2m7-3h2m12-6h1m-1 7h1" stroke="white" strokeWidth="3" strokeLinecap="round"/></>,
    REPAY:<><rect x="6" y="7" width="35" height="32" rx="8" fill={b} transform="rotate(-10 23 23)"/><rect x="5" y="12" width="39" height="30" rx="8" fill={fill}/><path d="M17 19l-5 6 5 5m-4-5h15q8 0 8 6t-8 5h-3" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></>
  }[kind as Kind]
  return <svg width="44" height="44" viewBox="0 0 48 48" aria-hidden style={{filter:'drop-shadow(0 4px 4px '+a+'25)'}}><defs><linearGradient id={key} x1=".18" y1=".05" x2=".75" y2="1"><stop stopColor={b}/><stop offset=".85" stopColor={a}/></linearGradient></defs>{shape}</svg>
}
