const fs=require('node:fs/promises');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {createRequire}=require('node:module');
const {SYSTEM_PROMPT}=require('./prompts.cjs');
const {writeJSON,readJSON}=require('../store.cjs');
const {readEvents,failedTurn}=require('./session-log.cjs');
const PATCH=`- id: session-log-deepseek
  disabled: true
- id: plugin-package-inventory-deepseek
  disabled: true
- id: persistent-pwsh
  disabled: true
- id: persistent-bash
  disabled: true
- id: tool-fs
  disabled: true
- id: tool-working-directory
  disabled: true
- id: llm-retry
  disabled: true
- id: llm-deepseek
  config:
    streamIdleTimeoutMs: 30000
    thinking: disabled
    reasoningEffort: off
`;
const textOf=event=>(event?.data?.message?.content||[]).filter(b=>b.type==='text').map(b=>b.text).join('');
function extract(events){
  const terminal=events.filter(e=>e.type==='turn/end').at(-1);
  if(terminal?.data?.reason?.kind!=='completed')return null;
  const message=events.filter(e=>e.type==='assistant/message').at(-1);
  const text=textOf(message);return text?{text,usage:message.data.usage||{},completed:true}:null;
}
class DshRunner{
  constructor(root){this.root=root;this.home=path.join(root,'dsh-home');this.pending=new Map();this.events=new Map();this.seq=0;this.child=null;this.key='';this.stderr='';this.cachedWrites=Promise.resolve();}
  redact(value){let s=String(value);if(this.key)s=s.split(this.key).join('[已隐藏凭据]');return s;}
  async settings(config){
    const defaultPath=path.join(process.env.APPDATA||'','npm/node_modules/@deepseek-ai/dsh/lib/bin.js');
    const entry=config.dshPath?path.resolve(config.dshPath):defaultPath;
    await fs.access(entry).catch(()=>{throw new Error('找不到 DSH，请安装 DSH 或在追更设置中指定 lib/bin.js 路径');});
    const pkg=JSON.parse(await fs.readFile(path.join(path.dirname(entry),'../package.json'),'utf8'));
    if(pkg.name!=='@deepseek-ai/dsh')throw new Error('指定路径不是官方 DSH 的 lib/bin.js');
    const req=createRequire(path.join(path.dirname(entry),'../package.json'));
    let key=process.env.DEEPSEEK_API_KEY;
    if(!key){const yaml=req('js-yaml');const file=path.join(process.env.DSH_HOME||path.join(process.env.USERPROFILE||'', '.dsh'),'.credentials.yaml');try{key=yaml.load(await fs.readFile(file,'utf8'))?.refs?.DEEPSEEK_API_KEY;}catch(e){if(e.code!=='ENOENT')throw new Error('无法读取 DSH 的本地调用凭据，请在 DSH 中检查 API Key');}}
    if(typeof key!=='string'||!key.trim())throw new Error('DSH 尚未保存 DeepSeek API Key；请先在 DSH 中配置官方 API Key');
    let executable=process.execPath;
    if(process.versions.electron){
      executable='';
      const candidates=[...(process.env.PATH||'').split(path.delimiter),path.join(process.env.ProgramFiles||'C:/Program Files','nodejs')];
      for(const dir of candidates){if(!dir)continue;const file=path.join(dir.replace(/^"|"$/g,''),'node.exe');try{if((await fs.stat(file)).isFile()){executable=file;break;}}catch{}}
      if(!executable)throw new Error('DSH 需要独立 Node.js 运行环境；未找到 node.exe，请先检查本机 DSH 安装');
    }
    return {entry,key,version:pkg.version,executable};
  }
  async start(config){
    if(this.child)return this.info;
    const spec=await this.settings(config);this.key=spec.key;
    await fs.mkdir(this.home,{recursive:true});const patch=path.join(this.root,'readonly-test.patch.yml');await fs.writeFile(patch,PATCH);
    const environment={...process.env,DSH_HOME:this.home,DEEPSEEK_API_KEY:this.key,DSH_SYSTEM_PROMPT:SYSTEM_PROMPT};delete environment.ELECTRON_RUN_AS_NODE;
    this.cacheError=null;
    this.child=spawn(spec.executable,[spec.entry,'--profile','sdk-minimal','--patch',patch],{
      cwd:this.root,windowsHide:true,stdio:['pipe','pipe','pipe'],env:environment,
    });
    const child=this.child;
    this.exit=new Promise(resolve=>child.once('close',resolve));
    child.on('error',e=>this.rejectAll(new Error('DSH 启动失败：'+e.message)));
    child.on('exit',code=>this.rejectAll(new Error(`DSH 已退出（${code}）${this.stderr?'：'+this.stderr.slice(-700):''}`)));
    child.stderr.on('data',b=>{this.stderr=this.redact(this.stderr+b.toString()).slice(-3000);});
    createInterface({input:child.stdout}).on('line',line=>this.onLine(line));
    try{
      const info=await this.rpc('initialize',{cwd:this.root,provider:'deepseek-official',model:config.model,reasoningEffort:'off',maxTokens:2048},30000);
      if(info?.serverInfo?.name!=='deepseek-harness-sdk-runtime')throw new Error('DSH 返回了未知的服务身份');
      this.info={version:spec.version,...info};return this.info;
    }catch(e){await this.close();throw e;}
  }
  rejectAll(e){for(const call of this.pending.values())call.reject(e);this.pending.clear();}
  rpc(method,params,timeout=20000){
    if(!this.child?.stdin.writable)return Promise.reject(new Error('DSH 未连接'));
    const id=++this.seq;
    return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('DSH 请求超时，保留任务等待确认，不自动重复调用'));},timeout);
      this.pending.set(id,{resolve:r=>{clearTimeout(timer);resolve(r);},reject:e=>{clearTimeout(timer);reject(e);}});
      this.child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,...params===undefined?{}:{params}})+'\n');
    });
  }
  onLine(line){
    let frame;try{frame=JSON.parse(line);}catch{return;}
    if(frame.id!==undefined&&this.pending.has(frame.id)){const call=this.pending.get(frame.id);this.pending.delete(frame.id);if(frame.error)call.reject(new Error(this.redact(frame.error.message||JSON.stringify(frame.error))));else call.resolve(frame.result);return;}
    if(frame.method==='session.event'){
      const {sessionId,event}=frame.params;if(!/^tracker-[a-f0-9-]+$/.test(sessionId))return;
      if(!this.events.has(sessionId))this.events.set(sessionId,[]);const events=this.events.get(sessionId);events.push(event);
      if(event.type==='turn/end'){const result=extract(events);if(result)this.cachedWrites=this.cachedWrites.then(()=>writeJSON(path.join(this.root,'calls',sessionId+'.json'),result)).catch(e=>{this.cacheError=e;});}
    }
    // This deployment has no interactive tools. Refuse unexpected server calls.
    if(frame.id!==undefined&&frame.method)this.child?.stdin.write(JSON.stringify({jsonrpc:'2.0',id:frame.id,error:{code:-32601,message:'Interactive operations are not available'}})+'\n');
  }
  async recover(sessionId){
    if(!/^tracker-[a-f0-9-]+$/.test(sessionId))throw new Error('无效的 DSH 会话编号');
    const file=path.join(this.root,'calls',sessionId+'.json');const cached=await readJSON(file,null);if(cached)return cached;
    const compressed=extract(await readEvents(this.home,sessionId));
    if(compressed){await writeJSON(file,compressed);return compressed;}
    const dir=path.join(this.home,'sessions');
    for(const entry of await fs.readdir(dir,{withFileTypes:true}).catch(()=>[])){
      if(!entry.isDirectory())continue;
      for(const log of [path.join(dir,entry.name,sessionId,'session.v4.jsonl'),path.join(dir,entry.name,sessionId+'.jsonl')]){
        let text;try{text=await fs.readFile(log,'utf8');}catch(e){if(e.code==='ENOENT')continue;throw e;}
        const events=[];for(const line of text.split('\n')){try{events.push(JSON.parse(line));}catch{}}
        const result=extract(events);if(result){await writeJSON(file,result);return result;}
      }
    }return null;
  }
  async attempts(){
    const out=[],dir=path.join(this.home,'sessions');
    for(const entry of await fs.readdir(dir,{withFileTypes:true}).catch(()=>[])){
      if(!entry.isDirectory()||entry.isSymbolicLink())continue;
      const parent=path.join(dir,entry.name);
      for(const session of await fs.readdir(parent,{withFileTypes:true})){
        if(!session.isDirectory()||session.isSymbolicLink()||!/^tracker-[a-f0-9-]+$/.test(session.name))continue;
        const events=await readEvents(this.home,session.name);
        const end=events.filter(e=>e.type==='turn/end').at(-1),message=events.filter(e=>e.type==='assistant/message').at(-1);
        const input=events.find(e=>e.type==='user/message'&&e.data?.content?.some(b=>b.type==='text'&&b.text.includes('帖子数据：')));
        out.push({id:session.name,reason:end?.data?.reason?.kind,usage:message?.data?.usage,prompt:input?.data.content.filter(b=>b.type==='text').map(b=>b.text).join(''),at:input?.time});
      }
    }return out;
  }
  async failure(sessionId){return failedTurn(await readEvents(this.home,sessionId));}
  async cleanup(keepId){
    const directories=[path.join(this.root,'calls')];
    const sessions=path.join(this.home,'sessions');
    for(const entry of await fs.readdir(sessions,{withFileTypes:true}).catch(()=>[]))if(entry.isDirectory()&&!entry.isSymbolicLink())directories.push(path.join(sessions,entry.name));
    for(const directory of directories)for(const entry of await fs.readdir(directory,{withFileTypes:true}).catch(()=>[])){
      if(!entry.isFile()||!/^tracker-[a-f0-9-]+\.jsonl?$/.test(entry.name)||entry.name.startsWith(keepId+'.'))continue;
      const file=path.join(directory,entry.name),stat=await fs.stat(file);if(stat.mtimeMs<Date.now()-7*86400000)await fs.unlink(file);
    }
    for(const directory of directories.slice(1))for(const entry of await fs.readdir(directory,{withFileTypes:true}).catch(()=>[])){
      if(!entry.isDirectory()||entry.isSymbolicLink()||!/^tracker-[a-f0-9-]+$/.test(entry.name)||entry.name===keepId)continue;
      const sessionDir=path.join(directory,entry.name);
      for(const log of await fs.readdir(sessionDir,{withFileTypes:true}))if(log.isFile()&&/^session\.v\d+\.jsonl$/.test(log.name)){const file=path.join(sessionDir,log.name);if((await fs.stat(file)).mtimeMs<Date.now()-7*86400000)await fs.unlink(file);}
      await fs.rmdir(sessionDir).catch(()=>{});
    }
  }
  async run(config,sessionId,prompt,signal){
    const cached=await this.recover(sessionId);if(cached)return cached;
    await this.start(config);
    if(signal.aborted)throw new Error('已暂停');
    try{
      await this.rpc('session/prompt',{sessionId,contentBlocks:[{type:'text',text:prompt}]});
      await this.rpc('session/wait',{sessionId},120000);
      await this.cachedWrites;
      if(this.cacheError)throw new Error('DSH 已完成，但本地结果保存失败，请保留会话记录后重试恢复');
      const result=await this.recover(sessionId);if(!result){const failure=await this.failure(sessionId);throw new Error(failure?.reason==='max-tokens'?'DSH 达到输出上限，未产生完整结果；本步骤失败，已完成判断保留':'DSH 未返回完整结果，未标记帖子已判断');}return result;
    }finally{this.events.delete(sessionId);}
  }
  async close(){
    const child=this.child;if(!child)return;
    if(child.exitCode===null&&child.signalCode===null){try{await this.rpc('shutdown',undefined,4000);}catch{}child.stdin.end();let timer;await Promise.race([this.exit,new Promise(resolve=>{timer=setTimeout(()=>{child.kill();resolve();},3000);})]);clearTimeout(timer);}
    await this.cachedWrites.catch(()=>{});this.child=null;this.key='';this.events.clear();
  }
}
module.exports={DshRunner,extract,PATCH};
