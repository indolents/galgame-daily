const fs=require('node:fs/promises');
const path=require('node:path');
const zlib=require('node:zlib');

// Harness appends one Zstandard frame per durable log batch. Node's one-shot
// decompressor returns only the first frame, so advance by bytes actually read.
function decodeLog(bytes){
 const chunks=[];let offset=0,total=0;
 while(offset<bytes.length){
  const result=zlib.zstdDecompressSync(bytes.subarray(offset),{info:true});
  const consumed=result.engine.bytesWritten;
  if(!Number.isSafeInteger(consumed)||consumed<=0||offset+consumed>bytes.length)throw new Error('DSH 压缩会话读取未前进');
  offset+=consumed;total+=result.buffer.length;
  if(total>64*1024*1024)throw new Error('DSH 会话超出恢复大小限制');
  chunks.push(result.buffer);
 }
 return Buffer.concat(chunks,total).toString('utf8');
}
async function readEvents(home,sessionId){
 if(!/^tracker-[a-f0-9-]+$/.test(sessionId))throw new Error('无效的 DSH 会话编号');
 const root=path.join(home,'sessions');
 for(const parent of await fs.readdir(root,{withFileTypes:true}).catch(()=>[])){
  if(!parent.isDirectory()||parent.isSymbolicLink())continue;
  for(const name of ['session.v4.jsonl','session.v4.jsonl.zstd']){
   const file=path.join(root,parent.name,sessionId,name);let bytes;
   try{bytes=await fs.readFile(file);}catch(e){if(e.code==='ENOENT'||e.code==='ENOTDIR')continue;throw e;}
   const text=name.endsWith('.zstd')?decodeLog(bytes):bytes.toString('utf8');
   return text.split('\n').flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
  }
 }
 return [];
}
function failedTurn(events){
 const end=events.filter(e=>e.type==='turn/end').at(-1);if(!end)return null;
 const message=events.filter(e=>e.type==='assistant/message').at(-1);
 const reason=end.data?.reason?.kind;
 const text=(message?.data?.message?.content||[]).filter(b=>b.type==='text').map(b=>b.text||'').join('');
 if(reason==='completed'&&text)return null;
 return {reason:reason==='completed'?'empty-output':reason||'unknown',detail:end.data?.reason?.reason?.kind,usage:message?.data?.usage||{},completed:false};
}
function failureMessage(failure){return failure.reason==='max-tokens'?'DSH 达到输出上限，思考和回答共用该额度，尚未生成完整介绍；已保存实际用量，可手动重试':failure.reason==='empty-output'?'DSH 已结束但没有返回介绍正文，可手动重试':failure.reason==='aborted'&&failure.detail==='disposed'?'DSH 运行在完成前被结束（disposed），没有可恢复的完整介绍，可手动重试':'DSH 已结束但未完成介绍（'+failure.reason+'），可手动重试';}
module.exports={decodeLog,readEvents,failedTurn,failureMessage};
