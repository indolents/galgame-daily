const fs=require('node:fs/promises');
const path=require('node:path');
const {threadId}=require('./tieba/parse.cjs');
const {forumFor}=require('../shared/tieba-catalog.cjs');
class ToolRegistry{
  constructor(){this.tools=new Map();}
  register(module){if(!module.manifest?.id||this.tools.has(module.manifest.id))throw new Error('工具 ID 缺失或重复');this.tools.set(module.manifest.id,module);}
  manifests(){return [...this.tools.values()].map(t=>t.manifest);}
  async invoke(id,action,payload){const tool=this.tools.get(id);if(!tool||!Object.hasOwn(tool.commands,action))throw new Error('未注册的工具或操作');return tool.commands[action](payload);}
}
async function loadBundledTools(registry,context){
  const root=path.join(__dirname,'tool-modules');
  for(const entry of await fs.readdir(root,{withFileTypes:true})){
    if(!entry.isDirectory()||!/^[-a-z0-9]+$/.test(entry.name))continue;
    const plugin=require(path.join(root,entry.name,'index.cjs'));
    if(plugin.apiVersion!==1||typeof plugin.activate!=='function')throw new Error(`工具模块 ${entry.name} 不兼容当前接口版本`);
    await plugin.activate(registry,context);
  }
}
function registerTieba(registry,{store,queue,adapter,emit}){
  let syncing=false;
  const sync=async()=>{if(syncing)throw new Error('正在读取收藏，请稍候');syncing=true;emit({syncing:true});try{const items=await adapter.favorites(p=>emit({syncing:true,syncProgress:p}));store.state.favorites=items;for(const job of store.state.jobs)if(job.tool==='tieba')job.forum=forumFor(job,store.state.posts,items);store.state.favoritesSyncedAt=new Date().toISOString();await store.save();emit();return {count:items.length};}finally{syncing=false;emit({syncing:false});}};
  registry.register({manifest:{id:'tieba',name:'贴吧帖子下载',version:'1.0.0',icon:'▤',description:'收藏同步、完整帖子下载与离线阅读',pages:[{id:'library',name:'收藏库',icon:'▥'},{id:'downloads',name:'下载中心',icon:'↓'}]},commands:{
    sync,
    downloadAll:async()=>{await sync();return queue.add(store.state.favorites);},
    download:async payload=>{const items=Array.isArray(payload?.urls)?payload.urls:[];if(!items.length||items.length>5000)throw new Error('请输入 1 至 5000 个帖子链接');return queue.add(items.map(url=>{const id=threadId(url);const fav=store.state.favorites.find(f=>f.id===id);return fav||{id,title:`帖子 ${id}`,forum:'',url:`https://tieba.baidu.com/p/${id}`};}),!!payload.refresh);},
    job:async p=>{if(!['pause','cancel','retry'].includes(p?.action))throw new Error('无效的任务操作');if(p.id&&typeof p.id!=='string')throw new Error('无效任务编号');return queue.act(p.action,p.id);},
    clearJobs:async()=>queue.clearTiebaJobs(),
    deletePost:async p=>{const id=threadId(p?.id);if(store.state.jobs.some(j=>j.postId===id&&['queued','running'].includes(j.status)))throw new Error('请先暂停该帖子的下载任务');const dir=store.postDir(id);const trash=path.join(store.root,'trash');await fs.mkdir(trash,{recursive:true});await fs.rename(dir,path.join(trash,id+'-'+Date.now()));store.state.posts=store.state.posts.filter(x=>x.id!==id);store.state.jobs=store.state.jobs.filter(j=>j.tool!=='tieba'||j.postId!==id);await store.save();emit();return true;}
  }});
}
module.exports={ToolRegistry,registerTieba,loadBundledTools};
