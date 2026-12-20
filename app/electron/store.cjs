const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {forumFor}=require('../shared/tieba-catalog.cjs');
const defaults={scene:'auto',appearance:'auto',birthday:'',fontSize:16,imageFit:'contain',requestDelay:1300};
function safeChild(root,...parts){const value=path.resolve(root,...parts);const rel=path.relative(path.resolve(root),value);if(rel.startsWith('..')||path.isAbsolute(rel))throw new Error('无效的本地存档路径');return value;}
async function readJSON(file,fallback){try{return JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return structuredClone(fallback);throw new Error(`无法读取数据文件 ${path.basename(file)}，请保留文件并从备份恢复：${e.message}`);}}
async function writeJSON(file,value){await fs.mkdir(path.dirname(file),{recursive:true});const temp=file+'.'+crypto.randomUUID()+'.tmp';await fs.writeFile(temp,JSON.stringify(value,null,2),'utf8');await fs.rename(temp,file);}
class Store{
  constructor(root){this.root=root;this.state={settings:{...defaults},favorites:[],jobs:[],posts:[],customScenes:[]};this.pending=Promise.resolve();}
  async init(){await fs.mkdir(this.root,{recursive:true});this.state=await readJSON(path.join(this.root,'index.json'),this.state);this.state.settings={...defaults,...this.state.settings};this.state.customScenes||=[];for(const job of this.state.jobs){if(job.tool==='tieba')job.forum=forumFor(job,this.state.posts,this.state.favorites);if(['running','queued'].includes(job.status)){job.status='paused';job.phase='上次退出时中断，可继续下载';}}await this.save();}
  save(){const snapshot=structuredClone(this.state);this.pending=this.pending.catch(()=>{}).then(()=>writeJSON(path.join(this.root,'index.json'),snapshot));return this.pending;}
  postDir(id){if(!/^\d+$/.test(id))throw new Error('无效的帖子编号');return safeChild(this.root,'posts',id);}
  async getPost(id){return readJSON(path.join(this.postDir(id),'post.json'),null);}
  async putPost(post){await writeJSON(path.join(this.postDir(post.id),'post.json'),post);const {floors,...summary}=post;const index=this.state.posts.findIndex(p=>p.id===post.id);if(index<0)this.state.posts.unshift(summary);else this.state.posts[index]=summary;await this.save();}
}
module.exports={Store,defaults,safeChild,readJSON,writeJSON};
