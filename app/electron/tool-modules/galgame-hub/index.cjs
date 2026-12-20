const path=require('node:path');
const {GalgameHub,SOURCE_URLS}=require('../../galgame/engine.cjs');
module.exports={apiVersion:1,async activate(registry,context){
 const {session,BrowserWindow,nativeImage}=require('electron');
 const publicSession=session.fromPartition('persist:galgame-public');
 publicSession.setUserAgent(publicSession.getUserAgent().replace(/\sElectron\/\S+/g,'').replace(/\sMonsterToolbox\/\S+/g,''));
 publicSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
 const isolated=process.argv.some(a=>a.includes('smoke')||a.startsWith('--probe-post='));
 const hub=new GalgameHub({root:path.join(context.store.root,'tools/galgame-hub'),emit:context.emit,auto:!isolated,fetcher:(url,options)=>publicSession.fetch(url,options),thumbnail:bytes=>{
  const image=nativeImage.createFromBuffer(bytes);if(image.isEmpty())throw new Error('封面图片格式无法识别');const size=image.getSize();return image.resize({width:Math.min(640,size.width),quality:'good'}).toJPEG(82);
 }});
 await hub.init();context.galgameHub=hub;context.registerService?.(hub);
 let sourceWindow=null;
 context.registerService?.({async dispose(){if(sourceWindow&&!sourceWindow.isDestroyed())sourceWindow.destroy();}});
 const openSource=async payload=>{
  const url=SOURCE_URLS[payload?.source];if(!url)throw new Error('未知的来源');
  if(sourceWindow&&!sourceWindow.isDestroyed()){sourceWindow.show();sourceWindow.focus();await sourceWindow.loadURL(url);return;}
  sourceWindow=new BrowserWindow({width:1100,height:800,title:'资料来源 · 魔物百宝箱',autoHideMenuBar:true,webPreferences:{session:publicSession,nodeIntegration:false,contextIsolation:true,sandbox:true}});
  const allowed=url=>{try{const u=new URL(url);return u.protocol==='https:'&&['www.dlsite.com','www.bugbug.news','bugbug.news','www.getchu.com','dlsoft.dmm.com','dlsoft.dmm.co.jp','special.dmm.com','www.dmm.com','accounts.dmm.com'].includes(u.hostname);}catch{return false;}};
  sourceWindow.webContents.on('will-navigate',(event,url)=>{if(!allowed(url))event.preventDefault();});
  sourceWindow.webContents.setWindowOpenHandler(({url})=>{if(allowed(url))void sourceWindow.loadURL(url);return {action:'deny'};});
  sourceWindow.on('closed',()=>{sourceWindow=null;});await sourceWindow.loadURL(url);
 };
 registry.register({manifest:{id:'galgame-hub',name:'Galgame 情报',version:'1.0.0',icon:'library',description:'BugBug 新作、DLsite 游戏、发售日历与收藏',pages:[{id:'news',name:'新作资讯',icon:'library'},{id:'daily-news',name:'每日速报',icon:'sparkles'},{id:'games',name:'DLsite 游戏',icon:'folder'},{id:'calendar',name:'发售日历',icon:'calendar'},{id:'favorites',name:'游戏收藏',icon:'heart'},{id:'hub-progress',name:'扫描与回溯',icon:'download'},{id:'hub-settings',name:'情报设置',icon:'settings'}]},commands:{
  state:()=>hub.view(),lockReport:p=>hub.lockReport(p),configure:p=>hub.configure(p),scan:p=>hub.start(p?.source==='bugbug'?'news':['vndb','shops'].includes(p?.source)?p.source:'dlsite'),backfill:p=>hub.start('backfill',p),analyze:()=>hub.start('analyze'),pause:()=>hub.pause(),retry:p=>hub.retry(p),favorite:p=>hub.favorite(p?.id),appointment:p=>hub.appointment(p),acknowledge:p=>hub.acknowledge(p?.ids),connection:()=>hub.checkConnection(),linkVndb:p=>hub.linkVndb(p),openSource,
 }});
}};
