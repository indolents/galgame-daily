const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const cheerio=require('cheerio');
const {normalizeURL}=require('./parse.cjs');
const {safeChild,writeJSON}=require('../store.cjs');
const {forumFor}=require('../../shared/tieba-catalog.cjs');
function allowedMedia(url){try{const u=new URL(url);return u.protocol==='https:'&&['baidu.com','bdimg.com','bdstatic.com','bcebos.com'].some(d=>u.hostname===d||u.hostname.endsWith('.'+d));}catch{return false;}}
function combine(a,b){const map=new Map(a.map(x=>[x.id,x]));for(const item of b)map.set(item.id,{...map.get(item.id),...item,replies:[...new Map([...(map.get(item.id)?.replies||[]),...(item.replies||[])].map(v=>[v.id,v])).values()]});return [...map.values()];}
class DownloadQueue{
  constructor(store,adapter,emit){this.store=store;this.adapter=adapter;this.emit=emit;this.running=false;this.controller=null;this.current=null;this.mediaPending=new Map();this.processors=new Map([['tieba',(job,signal)=>this.download(job,signal)]]);}
  registerProcessor(toolId,processor){if(this.processors.has(toolId)||typeof processor!=='function')throw new Error('任务处理器重复或无效');this.processors.set(toolId,processor);}
  async addTasks(toolId,items){if(!this.processors.has(toolId))throw new Error('工具未注册任务处理器');let added=0;for(const item of items){const resourceId=String(item.id||'');if(!resourceId||resourceId.length>120)throw new Error('任务资源编号无效');if(this.store.state.jobs.some(j=>j.tool===toolId&&j.postId===resourceId&&['queued','running'].includes(j.status)))continue;const now=new Date().toISOString();this.store.state.jobs.unshift({id:crypto.randomUUID(),tool:toolId,postId:resourceId,title:item.title||resourceId,payload:item.payload,status:'queued',phase:'等待执行',progress:0,page:0,pages:0,createdAt:now,updatedAt:now});added++;}await this.store.save();this.emit();void this.run();return {added};}
  async update(job,values){Object.assign(job,values,{updatedAt:new Date().toISOString()});await this.store.save();this.emit();}
  async add(items,refresh=false){let added=0;for(const item of items){if(!/^\d+$/.test(item.id))continue;if(this.store.state.jobs.some(j=>j.postId===item.id&&['queued','running'].includes(j.status)))continue;if(!refresh&&this.store.state.posts.some(p=>p.id===item.id&&p.complete))continue;const now=new Date().toISOString();this.store.state.jobs.unshift({id:crypto.randomUUID(),tool:'tieba',postId:item.id,title:item.title||`帖子 ${item.id}`,forum:forumFor(item,this.store.state.posts,this.store.state.favorites),status:'queued',phase:'等待下载',progress:0,page:0,pages:0,createdAt:now,updatedAt:now,refresh});added++;}await this.store.save();this.emit();void this.run();return {added};}
  async act(action,id){const jobs=id?this.store.state.jobs.filter(j=>j.id===id):this.store.state.jobs;
    for(const job of jobs){if(action==='pause'&&['running','queued'].includes(job.status)){if(job===this.current)this.controller?.abort('paused');else await this.update(job,{status:'paused',phase:'已暂停'});}
      if(action==='cancel'&&['running','queued','paused'].includes(job.status)){if(job===this.current)this.controller?.abort('cancelled');else await this.update(job,{status:'cancelled',phase:'已取消，已保存的内容保留'});}
      if(action==='retry'&&['failed','partial','paused','cancelled'].includes(job.status))await this.update(job,{status:'queued',error:undefined,phase:'等待继续下载',refresh:false,recoverRefresh:job.recoverRefresh||/第 \d+ 页返回重复楼层/.test(job.error||'')});}
    if(action==='retry')void this.run();return true;
  }
  async clearTiebaJobs(){
    const jobs=this.store.state.jobs.filter(job=>job.tool==='tieba');
    for(const job of jobs)if(['running','queued'].includes(job.status))await this.act('pause',job.id);
    const deadline=Date.now()+30000;
    while(this.current?.tool==='tieba'){
      if(Date.now()>deadline)throw new Error('正在保存下载进度，请稍后再清空任务记录');
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    this.store.state.jobs=this.store.state.jobs.filter(job=>job.tool!=='tieba');
    await this.store.save();this.emit();return {removed:jobs.length};
  }
  async run(){if(this.running)return;this.running=true;try{for(;;){const job=[...this.store.state.jobs].reverse().find(j=>j.status==='queued');if(!job)break;this.current=job;this.controller=new AbortController();await this.update(job,{status:'running',phase:job.tool==='tieba'?'读取帖子':'正在执行',error:undefined});try{const processor=this.processors.get(job.tool);if(!processor)throw new Error('找不到此工具的任务处理器');const result=await processor(job,this.controller.signal)||{complete:true,warnings:[]};await this.update(job,{status:result.complete?'completed':'partial',progress:100,phase:result.complete?(job.tool==='tieba'?'下载完成，已可离线阅读':'任务完成'):'已保存可获取的内容，部分内容缺失',error:result.warnings?.length?result.warnings.join('\n'):undefined});}catch(e){const reason=this.controller.signal.aborted?this.controller.signal.reason:null;await this.update(job,{status:reason==='paused'?'paused':reason==='cancelled'?'cancelled':'failed',phase:reason==='paused'?'已暂停，可继续':reason==='cancelled'?'已取消，已保存的内容保留':'任务失败，可重试',error:reason?undefined:e.message});}finally{this.current=null;this.controller=null;}}}finally{this.running=false;}}
  async download(job,signal){
    const id=job.postId,now=new Date().toISOString();let post=await this.store.getPost(id);
    if(!post)post={id,title:job.title,forum:job.forum||'',url:`https://tieba.baidu.com/p/${id}`,author:'',savedAt:now,updatedAt:now,pageCount:1,completedPages:[],floors:[],warnings:[],complete:false,assets:{}};
    post.warnings=[];post.complete=false;post.assets||={};post.commentPages||=[];post.updatedAt=now;
    if(job.refresh&&!post.refreshing){post.refreshing=true;post.refreshPages=[];post.contentWarnings=[];}
    if(job.recoverRefresh&&!post.refreshing){post.refreshing=true;post.refreshPages=[...post.completedPages];}
    post.refreshPages||=[];
    if(post.sourceFormat==='modern'&&this.adapter.modes)this.adapter.modes.set(id,'modern');
    post.contentWarnings||=[];const warnings=new Set(post.contentWarnings);
    const save=async()=>{post.floors.sort((a,b)=>a.number-b.number);post.warnings=[...warnings];await this.store.putPost(post);this.emit();};
    for(let start=1;start<=post.pageCount;){
      if(signal.aborted)throw new Error('任务停止');
      const width=start===1?1:3;const pageNumbers=Array.from({length:width},(_,i)=>start+i).filter(pn=>pn<=post.pageCount&&!(post.completedPages.includes(pn)&&post.commentPages.includes(pn)&&(!post.refreshing||post.refreshPages.includes(pn))));start+=width;
      if(!pageNumbers.length)continue;
      await this.update(job,{page:pageNumbers[0],pages:post.pageCount,phase:`正在读取第 ${pageNumbers[0]} / ${post.pageCount} 页`,progress:Math.round(50*(pageNumbers[0]-1)/post.pageCount)});
      const fetched=await Promise.allSettled(pageNumbers.map(pn=>this.adapter.post(id,pn,signal)));
      let pageError;
      for(let index=0;index<pageNumbers.length;index++){
      const pn=pageNumbers[index],result=fetched[index];if(result.status==='rejected'){pageError||=result.reason;continue;}
      const page=result.value;post.title=page.title;post.forum=page.forum;post.author=page.author;post.authorId=page.authorId;post.pageCount=Math.max(post.pageCount,page.pageCount);post.forumId=page.forumId||post.forumId;
      await this.update(job,{page:pn,pages:post.pageCount,title:post.title,forum:post.forum});
      for(const warning of page.warnings||[]){warnings.add(warning);if(!post.contentWarnings.includes(warning))post.contentWarnings.push(warning);}if(page.modern)post.sourceFormat='modern';
      if(post.pageCount>100000)throw new Error('帖子分页数量异常');
      const existingIds=new Set(post.floors.map(f=>f.id));if(pn>1&&page.floors.every(f=>existingIds.has(f.id))&&!post.completedPages.includes(pn)&&!post.refreshing)throw new Error(`第 ${pn} 页返回重复楼层，已保留现有存档，请登录后重试`);
      let commentsSaved=true;try{const comments=await this.adapter.totalComments(id,post.forumId,pn,signal);for(const floor of page.floors){const group=comments[floor.id];if(group){floor.replyCount=Math.max(floor.replyCount,group.count);floor.replies=combine(floor.replies,group.items);}}if(!post.commentPages.includes(pn))post.commentPages.push(pn);}catch(e){if(signal.aborted)throw e;commentsSaved=false;warnings.add(`第 ${pn} 页楼中楼总表未读取：${e.message}`);}
      for(const floor of page.floors){floor.sourceHtml=floor.html;floor.sourceAvatar=floor.avatar;for(const reply of floor.replies){reply.sourceHtml=reply.html;reply.sourceAvatar=reply.avatar;}}
      post.floors=combine(post.floors,page.floors);if(!post.completedPages.includes(pn))post.completedPages.push(pn);if(post.refreshing&&commentsSaved&&!post.refreshPages.includes(pn))post.refreshPages.push(pn);await save();
      }
      if(pageError)throw pageError;
    }
    for(let i=0;i<post.floors.length;i++){
      if(signal.aborted)throw new Error('任务停止');const floor=post.floors[i];
      floor.isOp=floor.number===1||!!(post.authorId&&floor.authorId===post.authorId)||floor.isOp;
      if(floor.replies.length>=floor.replyCount)continue;
      await this.update(job,{phase:`正在保存 ${floor.number} 楼的楼中楼`,progress:50+Math.round(25*i/post.floors.length),pages:post.pageCount,page:post.completedPages.length});
      try{let pages=Math.max(1,Math.ceil(floor.replyCount/10));for(let pn=1;pn<=pages;pn++){
        const replyPage=await this.adapter.replies(id,floor.id,pn,signal);pages=Math.max(pages,replyPage.pageCount);if(pages>10000)throw new Error('回复分页数量异常');for(const warning of replyPage.warnings||[]){warnings.add(warning);if(!post.contentWarnings.includes(warning))post.contentWarnings.push(warning);}
        const before=floor.replies.length;for(const reply of replyPage.items){reply.sourceHtml=reply.html;reply.sourceAvatar=reply.avatar;}floor.replies=combine(floor.replies,replyPage.items);
        if(floor.replies.length>=floor.replyCount)break;
        if(!replyPage.items.length||(pn>1&&floor.replies.length===before))break;
      }}catch(e){if(signal.aborted)throw e;warnings.add(`${floor.number} 楼的楼中楼：${e.message}`);}
      if(floor.replies.length<floor.replyCount)warnings.add(`${floor.number} 楼回复不完整：预期 ${floor.replyCount} 条，已保存 ${floor.replies.length} 条`);
      await save();
    }
    const targets=post.floors.flatMap(f=>[f,...f.replies]);
    let mediaDone=0;
    let nextTarget=0;
    const processTarget=async()=>{while(nextTarget<targets.length){const target=targets[nextTarget++];
      if(signal.aborted)throw new Error('任务停止');
      target.sourceAvatar??=target.avatar;target.sourceHtml??=target.html;
      target.avatar=await this.media(post,target.sourceAvatar,signal,warnings);
      const $=cheerio.load(target.sourceHtml||'',null,false);
      for(const el of $('img,video,source').toArray()){
        const node=$(el);const src=node.attr('src');if(src){if(src.includes('/editor/images/'))node.attr('class','tieba-emoticon');const local=await this.media(post,src,signal,warnings);if(local)node.attr('src',local);else{node.removeAttr('src');node.attr('alt',(node.attr('alt')||'图片')+'（未下载成功）');}}
        if(node.attr('poster')){const local=await this.media(post,node.attr('poster'),signal,warnings);if(local)node.attr('poster',local);else node.removeAttr('poster');}
      }
      target.html=$.html();mediaDone++;if(mediaDone%5===0||mediaDone===targets.length)await this.update(job,{phase:`保存头像与图文 ${mediaDone} / ${targets.length}`,progress:75+Math.round(24*mediaDone/targets.length)});
      if(mediaDone%20===0)await save();
    }};
    await Promise.all(Array.from({length:Math.min(3,targets.length)},()=>processTarget()));
    post.cover=post.floors.map(f=>{const $=cheerio.load(f.html||'',null,false);return $('img:not(.tieba-emoticon)').first().attr('src');}).find(Boolean)||'';
    post.complete=post.completedPages.length>=post.pageCount&&warnings.size===0;
    post.refreshing=false;post.refreshPages=[];
    await save();return post;
  }
  async media(post,url,signal,warnings){
    if(!url)return '';url=normalizeURL(url);if(!url)return '';if(url.startsWith('archive://'))return url;
    const key=post.id+'\0'+url;const pending=this.mediaPending.get(key);if(pending)return pending;
    const download=this.fetchMedia(post,url,signal,warnings);this.mediaPending.set(key,download);try{return await download;}finally{this.mediaPending.delete(key);}
  }
  async fetchMedia(post,url,signal,warnings){
    if(post.assets[url]){try{await fs.access(safeChild(this.store.postDir(post.id),'media',post.assets[url]));return `archive://post/${post.id}/media/${post.assets[url]}`;}catch{delete post.assets[url];}}
    if(!allowedMedia(url)){warnings.add('发现站外媒体，未自动下载：'+new URL(url).hostname);return '';}
    try{
      await this.adapter.throttle(signal,Math.max(250,Math.floor((this.adapter.delay?.()||1300)/4)));
      const response=await (this.adapter.mediaSession||this.adapter.session).fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(45000)]),headers:{Referer:post.url}});
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      if(!allowedMedia(response.url))throw new Error('媒体跳转到了站外地址');
      const type=(response.headers.get('content-type')||'').split(';')[0];
      const ext=({'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp','image/avif':'avif','image/bmp':'bmp','video/mp4':'mp4','video/webm':'webm'})[type];
      if(!ext)throw new Error('不支持的媒体类型 '+type);
      const limit=type.startsWith('video/')?200*1024*1024:40*1024*1024;if(Number(response.headers.get('content-length'))>limit)throw new Error('媒体文件超过大小限制');
      const chunks=[];let size=0;const reader=response.body.getReader();try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw new Error('媒体文件超过大小限制');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
      const name=crypto.createHash('sha256').update(url).digest('hex').slice(0,24)+'.'+ext;
      const file=safeChild(this.store.postDir(post.id),'media',name);await fs.mkdir(path.dirname(file),{recursive:true});const temp=file+'.tmp';await fs.writeFile(temp,Buffer.concat(chunks));await fs.rename(temp,file);post.assets[url]=name;
      return `archive://post/${post.id}/media/${name}`;
    }catch(e){if(signal.aborted)throw e;warnings.add(`媒体未保存：${new URL(url).hostname}（${e.message}）`);return '';}
  }
}
module.exports={DownloadQueue,allowedMedia,combine};
