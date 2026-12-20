// Only repair dangling punctuation at the very end, outside a JSON string.
// Never fill missing fields, close unfinished prose, or rewrite model content.
function readAnalysisJSON(raw){
 const input=String(raw||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
 try{return {value:JSON.parse(input),repaired:false};}catch{}
 let quoted=false,escaped=false;
 for(let i=0;i<input.length;i++){
  const c=input[i];
  if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue;}
  if(c==='"'){quoted=true;continue;}
  if(c===','){
   const tail=input.slice(i).match(/^,\s*"?\s*([}\]][}\]\s]*)$/);
   if(tail){try{return {value:JSON.parse(input.slice(0,i)+tail[1]),repaired:true};}catch{}}
  }
 }
 throw new Error('DSH 返回的介绍不是有效 JSON；原始结果已保存，不自动重新调用');
}
module.exports={readAnalysisJSON};
