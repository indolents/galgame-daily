const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const base='https://api.vndb.org/kana/tag';
const fields='name,aliases,description,category,searchable,applicable,vn_count';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const root=path.resolve(__dirname,'../data/vndb-tags/2026-11-06');
async function request(body){
 for(let attempt=0;attempt<5;attempt++){
  const response=await fetch(base,{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'MonsterToolbox/0.3.11 personal tag catalog'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
  if(response.status===429||response.status>=500){await sleep(Math.min(45000,5000*(attempt+1)));continue;}
  if(!response.ok)throw new Error('VNDB HTTP '+response.status);
  return response.json();
 }
 throw new Error('VNDB unavailable after bounded retries; checkpoint retained');
}
async function main(){
 await fs.mkdir(root,{recursive:true});const checkpoint=path.join(root,'download.checkpoint.json');
 let state;try{state=JSON.parse(await fs.readFile(checkpoint,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;state={source:base,startedAt:new Date().toISOString(),tags:[],lastId:null};}
 let more=true;
 while(more){
  const data=await request({filters:state.lastId?['id','>',state.lastId]:[],fields,sort:'id',results:100,count:!state.lastId});
  if(state.totalAtStart===undefined)state.totalAtStart=data.count;
  if(!Array.isArray(data.results)||data.more&&!data.results.length)throw new Error('Invalid response');
  for(const tag of data.results){if(!/^g\d+$/.test(tag.id)||typeof tag.name!=='string'||typeof tag.description!=='string')throw new Error('Invalid tag');if(state.tags.some(t=>t.id===tag.id))throw new Error('Duplicate tag '+tag.id);state.tags.push(tag);state.lastId=tag.id;}
  more=data.more;await fs.writeFile(checkpoint,JSON.stringify(state,null,2));console.log('Downloaded '+state.tags.length+' / '+state.totalAtStart+' tags');if(more)await sleep(1200);
 }
 const count=await request({results:0,count:true});if(state.tags.length!==count.count)throw new Error('Catalog changed during download; counts differ, checkpoint retained');
 const raw={source:base,documentation:'https://api.vndb.org/kana#post-tag',license:'https://vndb.org/d17',startedAt:state.startedAt,completedAt:new Date().toISOString(),complete:true,count:state.tags.length,tags:state.tags};
 const rawText=JSON.stringify(raw,null,2)+'\n';await fs.writeFile(path.join(root,'tags.raw.json'),rawText);
 const draft={sourceFile:'tags.raw.json',rawSha256:crypto.createHash('sha256').update(rawText).digest('hex'),language:'zh-CN',status:'untranslated',entries:Object.fromEntries(state.tags.map(t=>[t.id,{name_en:t.name,name_zh:null,description_en:t.description,description_zh:null,category:t.category,aliases:t.aliases,status:'untranslated'}]))};
 // Never overwrite future human-reviewed translations when refreshing the source.
 try{await fs.writeFile(path.join(root,'tags.zh-CN.draft.json'),JSON.stringify(draft,null,2)+'\n',{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;}
 const categories=state.tags.reduce((a,t)=>(a[t.category]=(a[t.category]||0)+1,a),{});
 const proof={complete:true,count:state.tags.length,apiCount:count.count,uniqueIds:new Set(state.tags.map(t=>t.id)).size,categories,rawBytes:Buffer.byteLength(rawText),rawSha256:draft.rawSha256,completedAt:raw.completedAt};
 await fs.writeFile(path.join(root,'verification.json'),JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
