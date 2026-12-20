function baiduURL(value){
 try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&(u.hostname==='baidu.com'||u.hostname.endsWith('.baidu.com'))?u.href:'';}catch{return '';}
}
function postURL(id){if(typeof id!=='string'||!/^\d{1,30}$/.test(id))throw new Error('无效的帖子 ID');return 'https://tieba.baidu.com/p/'+id;}
class TiebaBrowser{
 constructor({session,parent,electron=require('electron'),visible=true}){Object.assign(this,{session,parent,electron,visible});this.window=null;this.post='';}
 openPost(id){
  const url=postURL(id);this.post=url;
  let win=this.window;
  if(!win||win.isDestroyed()){
   const {BrowserWindow,Menu,clipboard,shell}=this.electron;
   win=new BrowserWindow({width:1180,height:850,minWidth:760,minHeight:540,parent:this.parent?.(),show:this.visible,title:'贴吧原帖 · 共用工具箱登录',backgroundColor:'#ffffff',autoHideMenuBar:false,webPreferences:{session:this.session,nodeIntegration:false,contextIsolation:true,sandbox:true,webviewTag:false}});
   this.window=win;
   const wc=win.webContents,history=wc.navigationHistory;
   win.setMenu(Menu.buildFromTemplate([
    {label:'后退',accelerator:'Alt+Left',click:()=>{if(history.canGoBack())history.goBack();}},
    {label:'前进',accelerator:'Alt+Right',click:()=>{if(history.canGoForward())history.goForward();}},
    {label:'刷新',accelerator:'CmdOrCtrl+R',click:()=>wc.reload()},
    {label:'回到原帖',click:()=>this.navigate(this.post)},
    {label:'复制链接',click:()=>{const url=baiduURL(wc.getURL());if(url)clipboard.writeText(url);}},
    {label:'外部浏览器',click:()=>{const url=baiduURL(wc.getURL())||this.post;if(url)void shell.openExternal(url).catch(()=>{});}},
    {label:'关闭阅读',accelerator:'CmdOrCtrl+W',click:()=>win.close()}
   ]));
   wc.setWindowOpenHandler(({url})=>{if(baiduURL(url))this.navigate(url);return {action:'deny'};});
   for(const eventName of ['will-navigate','will-redirect'])wc.on(eventName,(event,url)=>{if(!baiduURL(url))event.preventDefault();});
   wc.on('page-title-updated',(event,title)=>{event.preventDefault();win.setTitle((title||'贴吧原帖')+' · 工具箱内阅读');});
   wc.on('did-fail-load',(_event,code,_description,_url,isMainFrame)=>{if(isMainFrame&&code!==-3&&!win.isDestroyed())win.setTitle('贴吧加载失败 · 请点刷新或检查网络');});
   win.on('closed',()=>{if(this.window===win)this.window=null;});
  }
  if(this.visible){if(win.isMinimized())win.restore();win.show();win.focus();}
  this.navigate(url);return {opened:true};
 }
 navigate(url){
  const win=this.window;if(!win||win.isDestroyed()||!baiduURL(url))return;
  void win.loadURL(url).catch(error=>{if(error.code!=='ERR_ABORTED'&&!win.isDestroyed())win.setTitle('贴吧加载失败 · 请点刷新或检查网络');});
 }
 dispose(){if(this.window&&!this.window.isDestroyed())this.window.destroy();this.window=null;}
}
module.exports={TiebaBrowser,baiduURL,postURL};
