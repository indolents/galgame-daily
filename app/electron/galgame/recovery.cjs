const fs=require('node:fs/promises');
const path=require('node:path');
const {readJSON,safeChild}=require('../store.cjs');
const {readAnalysisJSON}=require('./analysis-json.cjs');
const {normal}=require('./sources.cjs');

// Older versions forgot the call ID after rejecting a completed answer. Recover
// its identity from the original user prompt, never from the model's game title.
function savedDocument(events){
 for(const event of events){
  if(event.type!=='user/message'||event.data?.source?.kind!=='user')continue;
  for(const block of event.data.content||[]){
   if(block.type!=='text')continue;
   const at=block.text.indexOf('\n资料：');if(at<0)continue;
   try{const doc=JSON.parse(block.text.slice(at+4));if(['dlsite','bugbug'].includes(doc.source)&&typeof doc.url==='string')return doc;}catch{}
  }
 }
 return null;
}
async function restoreSavedAnalyses(validate){
 const d=this.data;if(d.call)return 0;
 const failed=[...Object.values(d.records),...Object.values(d.articles)].filter(r=>r.analysisStatus==='error'&&(r.failedAnalysis||/DSH (作品版本字段无效|返回的介绍不是有效 JSON)/.test(r.error||'')));
 if(!failed.length)return 0;
 const names=(await fs.readdir(path.join(this.root,'results')).catch(()=>[])).filter(n=>/^tracker-[a-f0-9-]+\.json$/.test(n));
 const files=(await Promise.all(names.map(async name=>({name,at:(await fs.stat(path.join(this.root,'results',name))).mtimeMs})))).sort((a,b)=>b.at-a.at).map(f=>f.name);
 let restored=0,backedUp=false;
 for(const record of failed){
  const doc=record.source==='bugbug'?await readJSON(safeChild(this.root,'documents',record.documentFile||record.id+'.json'),null):null;
  const candidates=record.failedAnalysis?[record.failedAnalysis.id+'.json']:files;
  for(const filename of candidates){
   if(!/^tracker-[a-f0-9-]+\.json$/.test(filename))continue;
   const callId=filename.slice(0,-5),result=await readJSON(safeChild(this.root,'results',filename),null);
   if(!result||result.completed===false)continue;
   let items;try{items=validate(result.text,record.source);}catch{continue;}
   if(record.failedAnalysis){
    if(record.failedAnalysis.source!==record.source||record.failedAnalysis.recordId!==record.id)continue;
    if(record.source==='bugbug'&&record.failedAnalysis.contentHash!==record.contentHash)continue;
   }else{
    if(record.source==='dlsite'&&!items.some(i=>normal(i.title)===normal(record.title)))continue;
    const original=await this.runner.savedDocument?.(callId);if(!original||original.url!==record.url||original.source!==record.source)continue;
    if(record.source==='bugbug'&&(!doc||original.body!==(doc.body||record.original)))continue;
   }
   if(!backedUp){await fs.mkdir(path.join(this.root,'.backups'),{recursive:true});await fs.copyFile(path.join(this.root,'hub.json'),path.join(this.root,'.backups','before-analysis-recovery-'+Date.now()+'.json'));backedUp=true;}
   // These completed responses were already charged/settled when validation failed.
   d.call={id:callId,recordId:record.id,source:record.source,contentHash:record.contentHash,accounted:true};
   this.phase='正在恢复已保存介绍：'+record.title;
   await this.applyResult(result,doc);
   record.analysisRecovery={callId,at:this.now(),formatRepaired:readAnalysisJSON(result.text).repaired};
   await this.save();restored++;break;
  }
 }
 if(restored){this.phase='已从本地恢复 '+restored+' 份介绍，未调用 DSH';this.changed();}
 return restored;
}
module.exports={savedDocument,restoreSavedAnalyses};
