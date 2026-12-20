const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {Harness}=require('../electron/galgame/harness.cjs');
const {readJSON,writeJSON}=require('../electron/store.cjs');
const sourceRoot=path.resolve(__dirname,'../data/vndb-tags/2026-11-06');
const rawPath=path.join(sourceRoot,'tags.raw.json');
const draftPath=path.join(sourceRoot,'tags.zh-CN.draft.json');
const progressPath=path.join(sourceRoot,'.names-translation-progress.json');
const batchSize=50;
function parseJSON(value){return JSON.parse(String(value).trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}
async function main(){
 const raw=JSON.parse(await fs.readFile(rawPath,'utf8'));
 if(!raw.complete||raw.count!==raw.tags.length)throw new Error('Tag snapshot is incomplete');
 const draft=JSON.parse(await fs.readFile(draftPath,'utf8'));
 const sourceSha=crypto.createHash('sha256').update(JSON.stringify(raw.tags)).digest('hex');
 let progress=await readJSON(progressPath,{sourceSha,next:0,usage:0,completed:0});
 if(progress.sourceSha!==sourceSha)throw new Error('Translation checkpoint belongs to another tag snapshot');
 const config=await readJSON('C:/Users/Administrator/AppData/Roaming/MonsterToolbox/tools/galgame-hub/hub.json',null);
 if(!config)throw new Error('Could not read existing Harness configuration');
 const runner=new Harness(path.join(sourceRoot,'harness'));
 try{
  for(let start=progress.next;start<raw.tags.length;start+=batchSize){
   const slice=raw.tags.slice(start,start+batchSize),callId='tracker-'+crypto.randomUUID();
   const input=slice.map(t=>({id:t.id,name:t.name,aliases:t.aliases,meaningReference:t.description}));
   const makePrompt=(rows,hasMeaning)=>`你在翻译 VNDB Galgame 标签词典。为每条标签名称和每条别名单独翻译成自然、准确、易懂的简体中文。${hasMeaning?'meaningReference 是该标签的英文定义，只用于理解圈内含义，严禁输出、概述或翻译定义正文。':''}标签领域术语优先于逐词直译；区分寝取 Netorare、寝取らせ Netorase、寝取り Netori、Reverse NTR；区分女主在故事开始前已有性经验、全路线女主均为处女、可避免NTR与完全可避免NTR等不同标签；保留作品、系列、人名、术语缩写。中文别名直接照抄，原本不宜翻译的专名保留原文。按输入顺序一对一翻译所有标签和全部别名，不得丢项、合并、增加标签或篡改编号。仅返回 JSON：{"items":[{"id":"g1","name_zh":"中文标签名","aliases_zh":["中文别名"]}]}。必须恰好返回 ${rows.length} 项且 ID 与输入逐项完全相同。\n标签：${JSON.stringify(rows)}`;
   let result=await runner.run(config.config,callId,makePrompt(input,true),new AbortController().signal),response;
   try{response=parseJSON(result.text);}catch(e){
    console.log(JSON.stringify({retry:start,reason:'DSH did not return JSON; retrying names without definitions'}));
    const retryRows=slice.map(t=>({id:t.id,name:t.name,aliases:t.aliases}));
    result=await runner.run(config.config,'tracker-'+crypto.randomUUID(),makePrompt(retryRows,false),new AbortController().signal);
    response=parseJSON(result.text);
   }
   if(!Array.isArray(response.items)||response.items.length!==slice.length)throw new Error('Batch '+start+' returned the wrong item count; checkpoint retained');
   for(let i=0;i<slice.length;i++){
    const expected=slice[i],actual=response.items[i];
    if(actual.id!==expected.id||typeof actual.name_zh!=='string'||!actual.name_zh.trim()||!Array.isArray(actual.aliases_zh)||actual.aliases_zh.length!==expected.aliases.length||actual.aliases_zh.some(v=>typeof v!=='string'||!v.trim()))throw new Error('Batch '+start+' failed validation at '+expected.id+'; checkpoint retained');
    const target=draft.entries[expected.id];if(!target)throw new Error('Missing draft entry '+expected.id);
    target.name_zh=actual.name_zh.trim();target.aliases_zh=actual.aliases_zh.map(v=>v.trim());target.status='name-translated';
   }
   const actualUsage=result.usage?.totalTokens||0;progress={sourceSha,next:start+slice.length,usage:(progress.usage||0)+actualUsage,completed:start+slice.length,lastBatchAt:new Date().toISOString()};
   draft.translatedNames=progress.completed;draft.translationStatus=progress.completed===raw.tags.length?'names-complete':'names-in-progress';draft.translationUsage=progress.usage;
   await writeJSON(draftPath,draft);await writeJSON(progressPath,progress);
   console.log(JSON.stringify({completed:progress.completed,total:raw.tags.length,batchUsage:actualUsage,totalUsage:progress.usage}));
  }
  progress.finishedAt=new Date().toISOString();draft.translatedNames=raw.tags.length;draft.translationStatus='names-complete';await writeJSON(draftPath,draft);await writeJSON(progressPath,progress);
 }finally{await runner.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
