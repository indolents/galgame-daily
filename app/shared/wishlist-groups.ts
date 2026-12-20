import type {WishItem} from './wishlist';

export type WishGrouping='added'|'released'|'developer';
export interface WishGroup {key:string;label:string;items:WishItem[];}
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
export function addedDay(timestamp:number):string {
 if(!Number.isFinite(timestamp)||timestamp<=0)return '';
 const date=new Date(timestamp);if(!Number.isFinite(date.getTime()))return '';
 const parts=dayFormat.formatToParts(date),part=(type:string)=>parts.find(p=>p.type===type)!.value;
 return `${part('year')}-${part('month')}-${part('day')}`;
}
function released(value:string|undefined){
 const match=/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value||'');
 if(!match||Number(match[1])<1)return null;
 const [,year,month,day]=match;
 if(month&&(Number(month)<1||Number(month)>12))return null;
 if(day&&(Number(day)<1||Number(day)>new Date(Date.UTC(Number(year),Number(month),0)).getUTCDate()))return null;
 return {key:month?`${year}-${month}`:year,label:month?`${year} 年 ${Number(month)} 月`:`${year} 年 · 月份未定`,sort:`${year}-${month||'00'}-${day||'00'}`};
}
const byAdded=(a:WishItem,b:WishItem)=>(b.createdAt||0)-(a.createdAt||0)||collator.compare(a.title,b.title)||a.id.localeCompare(b.id);
export function groupWishes(items:WishItem[],mode:WishGrouping):WishGroup[]{
 const groups=new Map<string,WishGroup>();
 const add=(key:string,label:string,item:WishItem)=>{
  if(!groups.has(key))groups.set(key,{key,label,items:[]});
  const group=groups.get(key)!;if(!group.items.some(row=>row.id===item.id))group.items.push(item);
 };
 for(const item of items){
  if(mode==='developer'){
   const developers=item.metadata?.provider==='vndb'?(item.metadata.developers||[]).filter(d=>/^p\d+$/.test(d.id)&&d.name):[];
   if(!developers.length)add('unknown','会社待补充',item);
   for(const d of developers)add(d.id,d.original||d.name,item);
  }else if(mode==='released'){
   const date=released(item.releaseDate);
   add(date?.key||'unknown',date?.label||'发售日期待定 / 未知',item);
  }else{
   const day=addedDay(item.createdAt);
   add(day||'unknown',day?day.replace(/^(\d+)-(\d+)-(\d+)$/,'$1 年 $2 月 $3 日'):'添加日期未知',item);
  }
 }
 const result=[...groups.values()].sort((a,b)=>a.key==='unknown'?1:b.key==='unknown'?-1:mode==='developer'?collator.compare(a.label,b.label)||a.key.localeCompare(b.key):b.key.localeCompare(a.key));
 for(const group of result)group.items.sort(mode==='added'?byAdded:(a,b)=>{
  const x=released(a.releaseDate)?.sort||'',y=released(b.releaseDate)?.sort||'';
  return y.localeCompare(x)||byAdded(a,b);
 });
 return result;
}
