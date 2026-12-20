const {dayKey,normal}=require('./sources.cjs');

function articleDay(value){
 const match=typeof value==='string'&&value.match(/^(20\d{2}-\d{2}-\d{2})/);
 return match?match[1]:'';
}
function newsDay(game){return (game.events||[]).map(e=>articleDay(e.publishedAt)).filter(Boolean).sort().at(-1)||'';}
function pruneReports(data){
 const unlocked=Object.values(data.reports).filter(r=>!r.locked).sort((a,b)=>b.createdAt-a.createdAt||b.id.localeCompare(a.id));
 for(const report of unlocked.slice(3))delete data.reports[report.id];
}
function reportDocument(report){
 if(!report)throw new Error('这篇日报已不存在，可能已按保留规则清理');
 return {source:{kind:'daily',id:report.id,title:report.title,url:''},body:[report.title,...report.items.map(i=>[i.title,'厂商：'+(i.studio||'未明确说明'),'发售日期：'+(i.releaseDate||'未定'),i.introduction,i.gameplay,i.appeal,i.novelty,...i.sources.map(s=>'来源：'+s.title+' '+s.url)].join('\n'))].join('\n\n')};
}
const methods={
 finishDaily(){
  const d=this.data;
  for(const batch of Object.values(d.newsBatches)){
   if(batch.status!=='pending'||!batch.scanFinished||batch.articles.some(a=>!a.done))continue;
   const combined=new Map();
   for(const article of batch.articles)for(const item of article.items||[]){
    const key=item.vndbId||normal(item.title)+'|'+normal(item.studio);
    if(combined.has(key)){const old=combined.get(key);for(const source of item.sources)if(!old.sources.some(s=>s.url===source.url))old.sources.push(source);}
    else combined.set(key,structuredClone(item));
   }
   const items=[...combined.values()];
   if(items.length){const createdAt=this.now();d.reports[batch.id]={id:batch.id,title:dayKey(batch.startedAt)+' 新作速报',createdAt,scanAt:batch.startedAt,locked:false,backfill:batch.backfill,articleCount:batch.articles.length,warning:batch.warning||'',items};}
   // Keep only a receipt after publishing; deleted reports cannot regenerate on restart.
   batch.status=items.length?'published':'empty';batch.count=items.length;batch.articleCount=batch.articles.length;delete batch.articles;
  }
  pruneReports(d);
 },
 captureDaily(record,items){
  for(const batch of Object.values(this.data.newsBatches))if(batch.status==='pending')for(const article of batch.articles){
   if(article.id===record.id&&article.contentHash===record.contentHash&&!article.done){article.items=structuredClone(items);article.done=true;}
  }
  this.finishDaily();
 },
 async lockReport({id,locked}){
  if(typeof locked!=='boolean')throw new Error('日报锁定状态无效');
  const report=this.data.reports[id];if(!report)throw new Error('日报已不存在');
  report.locked=locked;pruneReports(this.data);await this.save();this.changed();return {retained:!!this.data.reports[id]};
 },
 dailyDocument(id){return reportDocument(this.data.reports[id]);}
};
module.exports={methods,articleDay,newsDay,pruneReports,reportDocument};
