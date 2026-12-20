// 系列扫描：把卡片里所有作品按系列分组，标出代数和发售日，便于人工核对挂的是哪一代
// node .runtime/check-series.cjs
const fs=require('node:fs');
const F=require('node:path').join(__dirname,'daily-data.json');
const d=JSON.parse(fs.readFileSync(F,'utf8'));

async function q(id){
 const r=await fetch('https://api.vndb.org/kana/vn',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filters:['id','=',id],fields:'id,title,alttitle,released,rating,relations.id,relations.relation,relations.title',results:1})});
 const j=await r.json();return j.results?.[0]||null;
}

(async()=>{
 const mine=d.cards.map(c=>c.vndb);
 const cache={};
 for(const id of mine){
  const v=cache[id]||await q(id);
  cache[id]=v;
  if(v?.relations)for(const r of v.relations)if(!cache[r.id]&&r.relation!=='alternative'){/* 懒加载 */}
 }
 // 收集同系列（只取 sequel/prequel/fandisc/side story/相同设定）
 const family=new Map();
 for(const id of mine){
  const v=cache[id];if(!v)continue;
  const key=(v.relations||[]).map(r=>r.id).concat(id).sort().join(',');
  if(!family.has(key))family.set(key,new Set());
  family.get(key).add(id);
  for(const r of v.relations||[]){
   if(['seq','preq','set','fan','side','par','ser'].includes(r.relation))family.get(key).add(r.id);
  }
 }
 let findings=0;
 for(const [key,set] of family){
  const ids=[...set];
  if(ids.length<2)continue;
  const rows=[];
  for(const id of ids){
   const v=cache[id]||await q(id);cache[id]=v;
   if(!v)continue;
   rows.push({id,title:v.alttitle||v.title,rel:v.released||'',rating:v.rating,mine:mine.includes(id)});
  }
  if(rows.length<2)continue;
  rows.sort((a,b)=>String(a.rel).localeCompare(String(b.rel)));
  findings++;
  console.log('\n系列（'+rows.length+' 部）：');
  for(const r of rows)console.log((r.mine?'  ✔ ':'    ')+r.id.padEnd(7)+' '+String(r.rel).padEnd(11)+' '+(r.rating??'—').toString().padEnd(5)+' '+r.title);
 }
 console.log('\n共发现系列组:',findings);
})().catch(e=>{console.error('失败',e.message);process.exit(1);});
