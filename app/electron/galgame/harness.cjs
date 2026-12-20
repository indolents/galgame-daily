const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {createRequire}=require('node:module');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {pathToFileURL}=require('node:url');
const {DshRunner,extract}=require('../tracker/dsh.cjs');
const {readJSON,writeJSON}=require('../store.cjs');
const {readEvents,failedTurn,failureMessage}=require('./session-log.cjs');
const {observerSource}=require('./harness-policy.cjs');
const {savedDocument}=require('./recovery.cjs');
const MAX_OUTPUT_TOKENS=16384;

// Reuse only the protocol transport. This module does not use the old tracker's
// sdk-minimal profile, API-key extraction, or replacement system prompt.
class Harness extends DshRunner{
 rejectAll(error){super.rejectAll(error);for(const pending of this.turns?.values()||[])pending.reject(error);this.turns?.clear();}
 onLine(line){
  super.onLine(line);let frame;try{frame=JSON.parse(line);}catch{return;}
  if(frame.method==='session.event'&&frame.params?.event?.type==='turn/end'){
   const {sessionId}=frame.params,pending=this.turns?.get(sessionId);if(pending){this.turns.delete(sessionId);this.cachedWrites.then(()=>pending.resolve()).catch(pending.reject);}
  }
 }
 async run(config,sessionId,prompt,signal){
  const cached=await this.recover(sessionId);if(cached)return cached;
  await this.start(config);signal.throwIfAborted();this.turns||=new Map();let timer;
  const finished=new Promise((resolve,reject)=>{timer=setTimeout(()=>{this.turns.delete(sessionId);reject(new Error('DSH 处理超时，保留调用编号，不自动重新提交'));},300000);this.turns.set(sessionId,{resolve,reject});});
  // Attach rejection handling before writing a prompt; a process can fail early.
  finished.catch(()=>{});
  try{
   await this.rpc('session/prompt',{sessionId,contentBlocks:[{type:'text',text:prompt}]});
   // 0.2.0 streams durable events and has no session/wait method.
   await finished;await this.cachedWrites;
   const result=await this.recover(sessionId);if(!result){const failure=await this.failure(sessionId);throw new Error(failure?failureMessage(failure):'DSH 未产生完整介绍，原始会话已保留');}return result;
  }finally{clearTimeout(timer);this.turns.delete(sessionId);this.events.delete(sessionId);}
 }
 async prepare(config){
  const install=path.resolve(config.dshInstall||'E:/deepseek harness');
  const executable=install.toLowerCase().endsWith('.exe')?install:path.join(install,'DeepSeek Harness.exe');
  const directory=path.dirname(executable),runtime=path.join(directory,'resources/app/dsh');
  const entry=path.join(runtime,'node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js');
  for(const file of [executable,entry])await fs.access(file).catch(()=>{throw new Error('找不到已测试的 DeepSeek Harness 安装，请在情报设置中选择正确安装目录');});
  const original=path.resolve(config.dshHome||process.env.DSH_HOME||path.join(os.homedir(),'.dsh'));
  if(original===this.home||original.startsWith(this.home+path.sep))throw new Error('DSH 原配置目录不能指向情报模块的临时目录');
  const profileSource=path.join(original,'profiles/desktop');
  const manifest=await readJSON(path.join(profileSource,'package.json'),null);if(!manifest)throw new Error('DSH 桌面配置不存在，无法继承提示词与插件');
  const req=createRequire(path.join(runtime,'node_modules/@deepseek-ai/dsh/package.json'));
  const yaml=req('js-yaml');
  const jsType=new yaml.Type('tag:yaml.org,2002:js',{kind:'scalar',construct:data=>data});
  const schema=yaml.DEFAULT_SCHEMA.extend([jsType]);
  const patches=yaml.load(await fs.readFile(path.join(profileSource,'cordis.patch.yml'),'utf8'),{schema})||[];
  const model=patches.find(row=>row.id==='agent-default-model');
  const bundles=(manifest.dsh?.profile?.bundles||[]).filter(name=>!['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','@deepseek-ai/dsh-sdk-app','@deepseek-ai/dsh-headless','dsh-onebot-qq'].includes(name));
  const inserts=patches.flatMap(row=>row.insert||[]).filter(row=>row.id==='dsh-purge'||bundles.includes(row.name));
  const profile=path.join(this.home,'profiles/galgame-hub-sdk');await fs.mkdir(profile,{recursive:true});
  for(const name of ['DEFAULT_PROMPT.md','prompt-inject.md','.credentials.yaml','cordis.patch.yml']){
   try{await fs.copyFile(path.join(original,name),path.join(this.home,name));}catch(e){if(e.code!=='ENOENT')throw e;}
  }
  const modules=path.join(profile,'node_modules'),target=path.join(profileSource,'node_modules');
  try{const stat=await fs.lstat(modules);if(!stat.isSymbolicLink()||path.resolve(await fs.realpath(modules))!==path.resolve(await fs.realpath(target)))throw new Error('隔离插件目录不是预期链接，请检查情报模块的 DSH 工作目录');}catch(e){if(e.code!=='ENOENT')throw e;if(bundles.length)await fs.symlink(target,modules,'junction');}
  await writeJSON(path.join(profile,'package.json'),{name:'monster-toolbox-galgame-harness',private:true,dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-sdk-app',...bundles]}}});
  const overlay=[...(model?[model]:[]),...(inserts.length?[{insert:inserts}]:[]),{id:'session-title-llm',disabled:true}];
  const purge=inserts.find(row=>row.id==='dsh-purge');
  if(purge)purge.config={...purge.config,autoApplyOnStart:false,autoUpdateOnStart:false,autoRevertOnMissing:false};
  if(this.webEnabled)overlay.push({id:'tool-web',disabled:false,config:{search:true,fetch:true,searchMaxQueries:2,searchMaxResults:6,searchTimeoutMs:60000,fetchTimeoutMs:30000,fetchMaxOutputChars:30000}});
  const observer=path.join(this.root,'prompt-receipt.mjs');
  await fs.writeFile(observer,observerSource(this.root,!!this.webEnabled));
  overlay.push({insert:[{id:'hub-prompt-receipt',name:observer}]});
  await fs.writeFile(path.join(profile,'cordis.patch.yml'),yaml.dump(overlay,{lineWidth:-1}));
  const pkg=await readJSON(path.join(runtime,'node_modules/@deepseek-ai/dsh/package.json'),{});
  return {executable,entry,directory,version:pkg.version,model:model?.config||{provider:'deepseek-official',model:'deepseek-flash'},plugins:bundles,original};
 }
 async start(config){
  if(this.child)return this.info;
  const spec=await this.prepare(config);this.cacheError=null;
  const env={...process.env,DSH_HOME:this.home,ELECTRON_RUN_AS_NODE:'1',DSH_DESKTOP_NODE_EXECUTABLE:spec.executable,DSH_TELEMETRY_DISABLED:'1'};
  delete env.DSH_SYSTEM_PROMPT;
  env.PATH=path.join(spec.directory,'resources/runtime/bin')+path.delimiter+(env.PATH||'');
  const child=spawn(spec.executable,['--expose-internals',spec.entry,'--profile','galgame-hub-sdk'],{cwd:this.root,windowsHide:true,stdio:['pipe','pipe','pipe'],env});
  this.child=child;this.stderr='';this.exit=new Promise(resolve=>child.once('close',resolve));
  child.on('error',e=>this.rejectAll(new Error('DSH 启动失败：'+e.message)));
  child.on('exit',code=>this.rejectAll(new Error('DSH 运行进程已退出（'+code+'）')));
  child.stderr.on('data',chunk=>{this.stderr=(this.stderr+chunk.toString()).slice(-2000);});
  createInterface({input:child.stdout}).on('line',line=>this.onLine(line));
  try{
   const info=await this.rpc('initialize',{cwd:this.root,provider:spec.model.provider,model:spec.model.model,...spec.model.reasoningEffort?{reasoningEffort:spec.model.reasoningEffort}:{},maxTokens:MAX_OUTPUT_TOKENS},45000);
   if(info?.serverInfo?.name!=='deepseek-harness-sdk-runtime')throw new Error('DSH 未返回预期的 Harness 协议身份');
   this.info={...info,version:spec.version,model:spec.model.model,plugins:spec.plugins};return this.info;
  }catch(e){await this.close();throw e;}
 }
 async recover(sessionId){
  const cached=await super.recover(sessionId);if(cached)return cached;
  const result=extract(await readEvents(this.home,sessionId));
  if(result)await writeJSON(path.join(this.root,'calls',sessionId+'.json'),result);return result;
 }
 async failure(sessionId){return failedTurn(await readEvents(this.home,sessionId));}
 async savedDocument(sessionId){return savedDocument(await readEvents(this.home,sessionId));}
 async close(){if(this.closing)return this.closing;this.closing=(async()=>{try{await super.close();}finally{await fs.unlink(path.join(this.home,'.credentials.yaml')).catch(()=>{});}})();try{await this.closing;}finally{this.closing=null;}}
}
module.exports={Harness,MAX_OUTPUT_TOKENS};
