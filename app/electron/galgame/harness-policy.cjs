const path=require('node:path');
function observerSource(root,webEnabled=false){
 const receipt=JSON.stringify(path.join(root,'prompt-receipts.jsonl'));
 return `import {appendFileSync} from 'node:fs';import {createHash} from 'node:crypto';
export const inject=['systemPrompt','tools'];
export function apply(ctx){
 const allowed=new Set(${JSON.stringify(webEnabled?['web_search','web_fetch']:[])});let calls=0;
 ctx.tools.guard(exec=>!allowed.has(exec.name)?'This task only permits public web search and fetch.':++calls>6?'Search budget reached. Finish with the available evidence.':undefined);
 ctx.on('system-prompt/assemble',assembly=>{
  assembly={...assembly,tools:assembly.tools.filter(t=>allowed.has(t.name))};
  appendFileSync(${receipt},JSON.stringify({at:Date.now(),toolCount:assembly.tools.length,toolNames:assembly.tools.map(t=>t.name),sections:assembly.sections.map(s=>({name:s.name,chars:String(s.text||'').length,sha256:createHash('sha256').update(String(s.text||'')).digest('hex')}))})+'\\n');return assembly;
 });
}`;
}
module.exports={observerSource};
