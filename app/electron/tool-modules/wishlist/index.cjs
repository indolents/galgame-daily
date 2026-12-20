const path=require('node:path');
const {Wishlist}=require('../../wishlist/engine.cjs');
const {publicFetcher}=require('../../wishlist/network.cjs');
const {readJSON,safeChild}=require('../../store.cjs');
const {textOnly}=require('../../tracker/content.cjs');
module.exports={apiVersion:1,async activate(registry,context){
 const {session,nativeImage}=require('electron');
 const publicSession=session.fromPartition('persist:wishlist-public');publicSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));
 const source=async(ref,signal)=>{
  if(ref.kind==='daily')return context.galgameHub.dailyDocument(ref.id);
  if(ref.kind==='news'){
   const hub=context.galgameHub,r=hub?.data.records[ref.id];if(!r||r.source!=='bugbug')throw new Error('这条新作资讯已不存在');
   const documents=[];for(const event of r.events||[]){const a=hub.data.articles[event.articleId];if(a?.documentFile){const d=await readJSON(safeChild(hub.root,'documents',a.documentFile),null);if(d?.body)documents.push(d.body);}}
   return {source:{...ref,title:r.title,url:r.url},workTitle:r.title,cover:r.cover,coverUrl:r.coverUrl,body:[r.title,r.original,...documents].filter(Boolean).join('\n').slice(0,180000)};
  }
  if(!/^\d+$/.test(ref.id))throw new Error('帖子编号无效');
  const saved=await context.store.getPost(ref.id);let title=saved?.title,floors=saved?.floors,warning='';
  if(ref.kind==='offline'&&!saved)throw new Error('离线帖子不存在，请先下载');
  if(ref.kind==='tracker'){
   const recommendation=context.tracker?.data.recommendations[ref.id];if(!recommendation||recommendation.deletedAt)throw new Error('推荐帖子不存在');title=title||recommendation.title;
   if(!floors?.length){floors=[];let page=1,pageCount=1;const seen=new Set();
    do{signal.throwIfAborted();const part=await context.adapter.post(ref.id,page,signal);pageCount=part.pageCount||1;for(const floor of part.floors||[])if(!seen.has(floor.id)){seen.add(floor.id);floors.push(floor);}if(part.warnings?.length)warning='部分楼层读取不完整：'+part.warnings.join('；');page++;}while(page<=pageCount&&page<=5&&floors.length<100);
    if(page<=pageCount)warning=[warning,'本次仅分析前 '+(page-1)+' 页，后续楼层未读取'].filter(Boolean).join('；');
   }
  }
  const chunks=[];let length=0;for(const floor of floors||[]){const text=textOnly(floor.html);if(!text)continue;const chunk=`${floor.number} 楼${floor.isOp?'（楼主）':''}：${text}`;if(length+chunk.length>170000){warning=[warning,'正文较长，仅分析前 17 万字'].filter(Boolean).join('；');break;}chunks.push(chunk);length+=chunk.length;}
  if(!chunks.length)throw new Error('没有可识别的文字正文');
  if(saved&&!saved.complete)warning=[warning,'此帖为部分离线存档，只分析已保存正文'].filter(Boolean).join('；');
  return {source:{...ref,title:title||'帖子 '+ref.id,url:'https://tieba.baidu.com/p/'+ref.id},body:chunks.join('\n'),warning};
 };
 const wishlist=new Wishlist({root:path.join(context.store.root,'tools/wishlist'),emit:context.emit,source,config:()=>context.galgameHub?.data.config||{},fetcher:publicFetcher((url,options)=>publicSession.fetch(url,options)),thumbnail:bytes=>{const image=nativeImage.createFromBuffer(bytes);if(image.isEmpty())throw new Error('封面格式无法识别');return image.resize({width:Math.min(640,image.getSize().width),quality:'good'}).toJPEG(82);}});
 await wishlist.init();context.wishlist=wishlist;context.registerService?.(wishlist);
 registry.register({manifest:{id:'wishlist',name:'愿望单',version:'1.0.0',icon:'heart',description:'从资讯与帖子识别作品，确认后收藏',pages:[{id:'galgame-wishes',name:'Galgame 愿望单',icon:'heart'},{id:'wish-candidates',name:'识别与确认',icon:'sparkles'},{id:'dlsite-wishes',name:'DLsite 愿望单',icon:'folder'},{id:'wish-settings',name:'资料接口设置',icon:'settings'}]},commands:{setPlayStatus:p=>wishlist.setPlayStatus(p),refreshMetadata:p=>wishlist.refreshMetadata(p),state:()=>wishlist.view(),analyze:p=>wishlist.start(p),research:p=>wishlist.research(p),refreshJob:p=>wishlist.refreshJob(p),restore:p=>wishlist.restore(p),recover:p=>wishlist.recover(p),retry:p=>wishlist.retry(p),pause:()=>wishlist.pause(),configure:p=>wishlist.configure(p),manual:p=>wishlist.manual(p),add:p=>wishlist.add(p),match:p=>wishlist.match(p),search:p=>wishlist.search(p),dismiss:p=>wishlist.dismiss(p),remove:p=>wishlist.remove(p),addDlsite:p=>wishlist.addDlsite(context.galgameHub?.data.records[p?.id])}});
}};
