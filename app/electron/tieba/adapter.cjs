const {BrowserWindow}=require('electron');
const crypto=require('node:crypto');
const {parseFavorites,parsePost,parseReplies,parseCommentJSON}=require('./parse.cjs');
const {parseModernPost,parseModernReplies}=require('./modern.cjs');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
class TiebaAdapter{
  constructor(ses,delay){this.session=ses;this.delay=delay;this.worker=null;this.lastRequest=0;this.throttlePending=Promise.resolve();this.pagePending=Promise.resolve();this.modes=new Map();this.replyOffsets=new Map();}
  throttle(signal,interval=this.delay()){const next=this.throttlePending.catch(()=>{}).then(async()=>{if(signal?.aborted)throw new Error('任务已停止');const ms=interval-(Date.now()-this.lastRequest);if(ms>0)await pause(ms);if(signal?.aborted)throw new Error('任务已停止');this.lastRequest=Date.now();});this.throttlePending=next;return next;}
  async browser(){if(!this.worker||this.worker.isDestroyed()){
    this.worker=new BrowserWindow({width:1180,height:840,show:false,title:'贴吧内容读取',webPreferences:{session:this.session,nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
    this.worker.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    this.worker.webContents.on('will-navigate',(event,url)=>{try{const u=new URL(url);if(!['https:','http:'].includes(u.protocol)||!(u.hostname==='baidu.com'||u.hostname.endsWith('.baidu.com')))event.preventDefault();}catch{event.preventDefault();}});
  }return this.worker;}
  page(url,signal){const next=this.pagePending.catch(()=>{}).then(()=>this.loadPage(url,signal));this.pagePending=next;return next;}
  async loadPage(url,signal){
    await this.throttle(signal);const win=await this.browser();
    if(this.captureNetwork&&!win.webContents.debugger.isAttached()){
      this.network=[];const watched=new Map();win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Network.enable');
      win.webContents.debugger.on('message',async(_event,method,params)=>{try{
        if(method==='Network.requestWillBeSent'&&/\/c\/f\/pb\/(page_pc|nestedFloor)/.test(params.request.url)){watched.set(params.requestId,{url:new URL(params.request.url).pathname,request:params.request.postData});}
        if(method==='Network.loadingFinished'&&watched.has(params.requestId)){const item=watched.get(params.requestId);watched.delete(params.requestId);const body=await win.webContents.debugger.sendCommand('Network.getResponseBody',{requestId:params.requestId});try{item.response=JSON.parse(body.base64Encoded?Buffer.from(body.body,'base64').toString('utf8'):body.body);}catch{item.response='non-json';}this.network.push(item);}
      }catch{}});
    }
    let timer;const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{if(!win.isDestroyed())win.webContents.stop();reject(new Error('贴吧页面加载超时，请稍后重试'));},60000);});
    const abort=()=>{if(!win.isDestroyed())win.webContents.stop();};signal?.addEventListener('abort',abort,{once:true});
    const domReady=new Promise(resolve=>win.webContents.once('dom-ready',resolve));
    try{try{await Promise.race([win.loadURL(url),domReady,timeout]);}catch(e){if(!(e.code==='ERR_ABORTED'||e.errno===-3||e.message?.includes('(-3)'))||signal?.aborted||win.isDestroyed())throw e;await pause(500);if(!allowedPage(win.webContents.getURL()))throw e;}await pause(1200);if(signal?.aborted)throw new Error('任务已停止');
      const result=await win.webContents.executeJavaScript(`(() => {const p=window.PageData||{};return {html:document.documentElement.outerHTML,meta:{title:p.thread?.title,forum:p.forum?.name,forumId:p.forum?.id,author:p.thread?.author_name,authorId:p.thread?.author_id,pageCount:p.pager?.total_page||p.thread?.total_page},text:document.body?.innerText||''};})()`);
      if(this.captureNetwork)result.vue=await win.webContents.executeJavaScript(`(() => {const candidates=[...document.querySelectorAll('div')].filter(n=>n.__vue__);const v=candidates.find(n=>n.__vue__.$pinia)?.__vue__;const p=v?.$pinia;return {components:candidates.slice(0,8).map(n=>({class:n.className,name:n.__vue__.$options.name,pinia:!!n.__vue__.$pinia})),piniaKeys:Object.keys(p||{}),stores:p?._s?[...p._s.keys()]:[],states:p?._s?[...p._s].filter(([k])=>/pb|floor/i.test(k)).map(([k,s])=>({id:k,keys:Object.keys(s),stateKeys:Object.keys(s.$state||{})})):[]};})()`);
      if(/安全验证|百度安全验证|请输入验证码/.test(result.text)&&!result.html.includes('d_post_content')){this.allowVisualAssets=true;win.show();throw new Error('贴吧要求安全验证，已打开内容窗口。请完成验证后重试任务。');}
      if(this.captureNetwork)result.network=this.network;
      if(win.isVisible())win.hide();return result;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
  }
  async json(url,signal){await this.throttle(signal);const response=await this.session.fetch(url,{signal,headers:{Referer:'https://tieba.baidu.com/'}});if(!response.ok)throw new Error(`贴吧请求失败（HTTP ${response.status}）`);try{return await response.json();}catch{throw new Error('楼中楼接口未返回有效数据，可能需要登录或安全验证');}}
  async readAPI(endpoint,body,signal){
    if(!['/c/f/pb/page_pc','/c/f/pb/nestedFloor'].includes(endpoint))throw new Error('不支持此读取接口');
    if(this.tbs===undefined){try{const r=await this.session.fetch('https://tieba.baidu.com/dc/common/tbs',{signal:AbortSignal.timeout(20000)});this.tbs=(await r.json()).tbs||'';}catch{this.tbs='';}}
    await this.throttle(signal);const data={...body,tbs:this.tbs,subapp_type:'pc',_client_type:20};
    const canonical=Object.keys(data).sort().map(k=>k+'='+String(data[k])).join('');
    data.sign=crypto.createHash('md5').update(canonical+'36770b1f34c9bbf2e7d1a99d2b82fa9e').digest('hex');
    const response=await this.session.fetch('https://tieba.baidu.com'+endpoint,{method:'POST',credentials:'include',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(45000)]):AbortSignal.timeout(45000),headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','X-Requested-With':'XMLHttpRequest',Referer:`https://tieba.baidu.com/p/${body.kz||body.tid||body.thread_id||''}`},body:new URLSearchParams(Object.entries(data).map(([k,v])=>[k,String(v)])).toString()});
    if(!response.ok)throw new Error(`贴吧新版接口请求失败（HTTP ${response.status}）`);return response.json();
  }
  async favorites(onProgress){
    const items=new Map();let pages=1;
    for(let pn=1;pn<=pages;pn++){
      const {html}=await this.page(`https://tieba.baidu.com/i/i/storethread?pn=${pn}`);
      const parsed=parseFavorites(html);const before=items.size;for(const item of parsed.items)items.set(item.id,item);
      pages=Math.max(pages,parsed.pages);if(pages>5000)throw new Error('收藏分页数量异常，已停止读取');
      if(pn>1&&parsed.items.length&&items.size===before)throw new Error('收藏分页返回重复内容，已停止读取，未覆盖旧列表');
      onProgress?.({page:pn,pages,count:items.size});
    }return [...items.values()];
  }
  async post(id,pn,signal){
    let modernError;
    if(this.modes.get(id)!=='legacy')try{const response=await this.readAPI('/c/f/pb/page_pc',{kz:id,pn,r:0,lz:0,mark_type:0,back:0,session_request_times:pn},signal);const parsed=parseModernPost(response,pn);this.modes.set(id,'modern');return parsed;}catch(e){if(signal?.aborted||this.modes.get(id)==='modern')throw e;modernError=e;}
    try{const result=await this.page(`https://tieba.baidu.com/p/${id}?pn=${pn}&see_lz=0`,signal);const parsed=parsePost(result.html,result.meta,id);this.modes.set(id,'legacy');return parsed;}catch(e){throw new Error(modernError?`${modernError.message}；${e.message}`:e.message);}
  }
  async totalComments(id,fid,pn,signal){if(this.modes.get(id)==='modern')return {};return parseCommentJSON(await this.json(`https://tieba.baidu.com/p/totalComment?tid=${id}&fid=${encodeURIComponent(fid||'')}&pn=${pn}&see_lz=0&t=${Date.now()}`,signal));}
  async replies(id,pid,pn,signal){
    if(this.modes.get(id)==='modern'){const offset=pn===1?0:(this.replyOffsets.get(pid)||0);const response=await this.readAPI('/c/f/pb/nestedFloor',{post_id:pid,thread_id:id,offset},signal);const parsed=parseModernReplies(response,pn);this.replyOffsets.set(pid,parsed.cursor||offset+parsed.items.length);return parsed;}
    await this.throttle(signal);const response=await this.session.fetch(`https://tieba.baidu.com/p/comment?tid=${id}&pid=${pid}&pn=${pn}&t=${Date.now()}`,{signal,headers:{Referer:`https://tieba.baidu.com/p/${id}`}});if(!response.ok)throw new Error(`回复读取失败（HTTP ${response.status}）`);const html=await response.text();return parseReplies(html);
  }
  dispose(){if(this.worker&&!this.worker.isDestroyed())this.worker.destroy();}
}
module.exports={TiebaAdapter};
function allowedPage(url){try{const u=new URL(url);return u.protocol==='https:'&&u.hostname==='tieba.baidu.com';}catch{return false;}}
