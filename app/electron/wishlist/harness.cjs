const path=require('node:path');
const {Harness}=require('../galgame/harness.cjs');
const {readEvents}=require('../galgame/session-log.cjs');
const {writeJSON}=require('../store.cjs');
function publicURL(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}}
function usageForEvents(events){const usage={};for(const e of events)if(e.type==='assistant/message')for(const [key,value] of Object.entries(e.data?.usage||{}))if(typeof value==='number')usage[key]=(usage[key]||0)+value;return usage;}
function webEvidence(events){
 const queries=[],sources=[],errors=[];let searches=0;const seen=new Set();
 for(const event of events){
  const d=event.data||{};
  if(event.type==='tool/call'&&d.name==='web_search'){
   searches++;let args=d.arguments;try{if(typeof args==='string')args=JSON.parse(args);}catch{}
   for(const query of args?.queries||[])if(typeof query==='string'&&!queries.includes(query))queries.push(query.slice(0,500));
  }
  if(event.type==='tool/result'){
   const meta=d.meta||{},list=meta.sources||[];
   for(const source of list){const url=publicURL(source.url);if(url&&!seen.has(url)){seen.add(url);sources.push({url,title:String(source.title||url).slice(0,300),snippet:String(source.snippet||'').slice(0,1500)});}}
   const url=publicURL(meta.finalUrl||meta.url);if(url&&!seen.has(url)&&Number(meta.status??meta.statusCode??200)<400){seen.add(url);sources.push({url,title:url,snippet:''});}
   const text=(d.message?.content||[]).filter(b=>b.type==='text').map(b=>b.text).join('\n');
   if(d.message?.isError||/^Error:/i.test(text))errors.push(text.slice(0,1500));
  }
 }
 return {queries:queries.slice(0,12),sources:sources.slice(0,40),errors:errors.slice(0,6),searches};
}
class WishlistHarness extends Harness{
 constructor(root){super(root);this.webEnabled=true;}
 onLine(line){
  super.onLine(line);let event;try{event=JSON.parse(line).params?.event;}catch{return;}
  if(event?.type==='tool/call'&&['web_search','web_fetch'].includes(event.data?.name))this.onActivity?.(event.data.name==='web_search'?'DSH 正在联网搜索 Galgame 资料':'DSH 正在读取来源并核对作品');
 }
 async recover(id){
  const result=await super.recover(id);if(!result)return null;
  let events=await readEvents(this.home,id);if(!events.length)events=this.events.get(id)||[];
  if(!events.length)return result;
  const usage=usageForEvents(events);
  const enhanced={...result,usage:Object.keys(usage).length?usage:result.usage,web:webEvidence(events)};
  await writeJSON(path.join(this.root,'calls',id+'.json'),enhanced);return enhanced;
 }
 async failure(id){const failure=await super.failure(id);if(!failure)return null;const usage=usageForEvents(await readEvents(this.home,id));return {...failure,usage:Object.keys(usage).length?usage:failure.usage};}
}
module.exports={WishlistHarness,webEvidence,publicURL};
