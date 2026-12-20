// 生成日报网页：node .runtime/build-daily.cjs <data.json> [out.html]
// 作品卡片只需给 VNDB id，脚本自动取封面/评分/标签并缓存到 daily/covers/
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {fillAll,lookup}=require('./dlsite-desc.cjs');

const ROOT=process.env.GALGAME_DAILY_DIR||path.join(__dirname,'daily');
const API='https://api.vndb.org/kana/vn';
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

async function vn(id){
 const body=JSON.stringify({filters:['id','=',id],fields:'id,title,alttitle,image.url,rating,released,developers.name,tags.name,tags.rating,tags.category',results:1});
 let last;
 for(let i=0;i<3;i++){
  try{
   const r=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body});
   if(r.ok){const j=await r.json();return j.results?.[0]||null;}
   last=new Error('VNDB '+r.status);
  }catch(e){last=e;}
  await new Promise(r=>setTimeout(r,700*(i+1)));
 }
 throw last;
}
async function grab(url,file){
 if(fs.existsSync(file))return;
 const r=await fetch(url);if(!r.ok)throw new Error('封面 '+r.status);
 fs.writeFileSync(file,Buffer.from(await r.arrayBuffer()));
}
// 按标题在 VNDB 里找条目，只认标题完全对得上的，避免挂错
const normTitle=s=>String(s||'').replace(/[\s\u3000~～〜・·\-–—:：!！?？'"“”「」『』\[\]［］()（）]/g,'').toLowerCase();
async function searchVN(name){
 try{
  const r=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filters:['search','=',name],fields:'id,title,alttitle,image.url,rating,released,developers.name,tags.name,tags.rating,tags.category',results:8})});
  if(!r.ok)return null;
  const j=await r.json(),k=normTitle(name);
  return (j.results||[]).find(v=>normTitle(v.alttitle)===k||normTitle(v.title)===k)||null;
 }catch(e){return null;}
}
const tagStr=v=>(v.tags||[]).filter(t=>t.rating>1.2).sort((a,b)=>b.rating-a.rating).slice(0,4).map(t=>t.name).join(' / ');
// 取全部女角色立绘：role=main/primary 且 sex=f/b，按 VNDB 返回顺序，最多 5 张
async function femChars(vnid,limit=5){
 const body=JSON.stringify({filters:['vn','=',['id','=',vnid]],fields:'id,name,sex,image.url,vns.role',results:30});
 for(let i=0;i<3;i++){
  try{
   const r=await fetch('https://api.vndb.org/kana/character',{method:'POST',headers:{'Content-Type':'application/json'},body});
   if(r.ok){
    const j=await r.json();
    const isF=c=>Array.isArray(c.sex)?(c.sex.includes('f')||c.sex.includes('b')):(c.sex==='f'||c.sex==='b');
    const rank=c=>(c.vns||[]).some(v=>v.role==='primary')?0:1;
    const all=(j.results||[]).filter(c=>c.image&&c.image.url&&isF(c)&&(c.vns||[]).some(v=>v.role==='main'||v.role==='primary'))
      .sort((a,b)=>rank(a)-rank(b));
    return {list:all.slice(0,limit),total:all.length};
   }
  }catch(e){}
  await new Promise(r=>setTimeout(r,600));
 }
 return {list:[],total:0};
}

function withWorks(text,map){
 if(!map)return text;
 const names=Object.keys(map).sort((a,b)=>b.length-a.length).map(n=>n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
 if(!names.length)return text;
 return text.replace(new RegExp('('+names.join('|')+')','g'),m=>`<span class="work" data-v="${map[m]}">${m}</span>`);
}

function card(c){
 const tags=(c.tags||[]).filter(t=>t.rating>1.2).sort((a,b)=>b.rating-a.rating).slice(0,5);
 const main=c.alttitle||c.title;
 const sub=c.alttitle&&c.alttitle!==c.title?c.title:'';
 const link='https://vndb.org/'+c.id;
 const cover=c.hasCover
  ?`<a class="nimg" href="${link}" target="_blank" rel="noreferrer noopener"><img src="${esc(c.src)}" alt="${esc(main)}封面" loading="lazy"></a>`
  :`<div class="nimg nfallback"><span>${esc(c.developers?.[0]?.name||'VNDB')}</span></div>`;
 const chars=c.chars&&c.chars.length
  ?`<div class="cstrip" aria-label="女角色立绘">${c.chars.map(x=>`<a href="${link}" target="_blank" rel="noreferrer noopener" title="${esc(x.name)}"><img src="${esc(x.src)}" alt="${esc(x.name)}" loading="lazy"></a>`).join('')}${c.charTotal>c.chars.length?`<span class="more">+${c.charTotal-c.chars.length}</span>`:''}</div>`
  :'';
 return `<article class="ncard wcard" id="work-${esc(c.id)}">
  ${cover}
  <div class="nbody">
   <div class="nmeta"><span class="nst rate">${c.rating?c.rating.toFixed(1):'—'}</span>${c.developers?.[0]?`<span>${esc(c.developers[0].name)}</span>`:''}${c.released?`<span class="dot">·</span><span>${esc(c.released)}</span>`:''}<a class="nsrc" href="${link}" target="_blank" rel="noreferrer noopener">VNDB ↗</a></div>
   <h3><a href="${link}" target="_blank" rel="noreferrer noopener">${esc(main)}</a></h3>
   ${sub?`<div class="alt">${esc(sub)}</div>`:''}
   <ul class="tags">${tags.map(t=>`<li>${esc(t.name)}</li>`).join('')}</ul>
  </div>
  ${chars}</article>`;
}

// 资讯正文按空行/换行拆段，长文也能读
function paras(text,map){
 return String(text||'').split(/\n+/).map(t=>t.trim()).filter(Boolean)
  .map(t=>`<p class="ntext">${withWorks(esc(t),map)}</p>`).join('');
}

// 全文翻译放进折叠，卡片保持短；太短的不折叠，直接显示
function fullText(text,map){
 const t=String(text||'').trim();
 if(!t)return '';
 const body=paras(t,map);
 if(t.replace(/\s/g,'').length<90)return body;
 const n=t.replace(/\s/g,'').length;
 return `<details class="fulltext"><summary>展开全文翻译<span class="len">${n} 字</span></summary>${body}</details>`;
}

// 资讯卡：横版，左封面右正文，正文里的作品名可悬停
function newsCard(x,map){
 const tags=x.tags||[];
 const state=tags[0]||'';
 const rest=tags.slice(1);
 const cls=/已发售|已发布/.test(state)?'old':/活动|联动|复刻|周年/.test(state)?'act':/榜单|综述|排行/.test(state)?'list':'';
 const left=x._cover
  ?`<a class="nimg" href="${esc(x.url||'#')}" target="_blank" rel="noreferrer noopener"><img src="${esc(x._cover)}" alt="" loading="lazy"></a>`
  :`<div class="nimg nfallback"><span>${esc(x.studio||'资讯')}</span></div>`;
 return `<article class="ncard">
  ${left}
  <div class="nbody">
   <div class="nmeta">${state?`<span class="nst ${cls}">${esc(state)}</span>`:''}${x.studio?`<span>${esc(x.studio)}</span>`:''}${x.date?`<span class="dot">·</span><span>${esc(x.date)}</span>`:''}${x.url?`<a class="nsrc" href="${esc(x.url)}" target="_blank" rel="noreferrer noopener">BugBug 原文 ↗</a>`:''}</div>
   <h3>${esc(x.title)}</h3>
   ${x.desc?`<p class="nlead">${withWorks(esc(x.desc),map)}</p>`:''}
   ${fullText(x.full,map)}
   ${rest.length?`<ul class="tags">${rest.map(t=>`<li>${esc(t)}</li>`).join('')}</ul>`:''}
  </div></article>`;
}

// DLsite 卡：同样横版，带 RJ 号，点封面或标题进官方页
function dlCard(x){
 const href=x.url||(x.rj?`https://www.dlsite.com/maniax/work/=/product_id/${x.rj}.html`:'');
 const day=x.day>1?`第 ${x.day} 天`:'今日新增';
 const left=x.cover
  ?`<a class="nimg" href="${esc(href||'#')}" target="_blank" rel="noreferrer noopener"><img src="${esc(x.cover)}" alt="" loading="lazy"></a>`
  :`<div class="nimg nfallback"><span>${esc(x.studio||'DLsite')}</span></div>`;
 const title=href?`<a href="${esc(href)}" target="_blank" rel="noreferrer noopener">${esc(x.title)}</a>`:esc(x.title);
 return `<article class="ncard">
  ${left}
  <div class="nbody">
   <div class="nmeta"><span class="nst tp">${esc(x.type||'作品')}</span><span class="nst day${x.day>1?'':' new'}">${day}</span>${x.studio?`<span>${esc(x.studio)}</span>`:''}${x.date?`<span class="dot">·</span><span>${esc(x.date)}</span>`:''}${href?`<a class="nsrc" href="${esc(href)}" target="_blank" rel="noreferrer noopener">DLsite ↗</a>`:''}</div>
   <h3>${title}</h3>
   ${x.rj?`<div class="rj">${esc(x.rj)}</div>`:''}
   ${x.desc?`<p class="ntext">${esc(x.desc)}</p>`:''}
   ${(x.tags||[]).length?`<ul class="tags">${x.tags.map(t=>`<li>${esc(t)}</li>`).join('')}</ul>`:''}
  </div></article>`;
}

// 头图立绘：从本期作品里挑最多 3 位女主角，同一部作品最多取 2 张
function pickHeroChars(cards){
 const picked=[];
 for(const c of cards){
  let n=0;
  for(const ch of c.chars||[]){
   if(picked.length>=3||n>=2)break;
   picked.push(ch);n++;
  }
  if(picked.length>=3)break;
 }
 return picked;
}

// 用本地 PowerShell 把白底立绘抠成透明 PNG，供头图贴纸使用；失败不阻塞日报
function makeCutouts(chars,outDir){
 if(!chars.length)return;
 // 手机版没有 PowerShell / cutout.ps1：直接跳过立绘抠图（头图只是少了贴纸，日报照常）
 if(process.platform!=='win32'||!fs.existsSync(path.join(__dirname,'cutout.ps1')))return;
 const cutDir=path.join(outDir,'chars-cut');
 fs.mkdirSync(cutDir,{recursive:true});
 const pairs=[];
 for(const ch of chars){
  const src=path.join(outDir,ch.src);
  const dst=path.join(cutDir,ch.id+'.png');
  if(!fs.existsSync(src)||fs.existsSync(dst))continue;
  pairs.push(src,dst);
 }
 if(!pairs.length)return;
 const helper=path.join(__dirname,'cutout.ps1');
 const winPs='C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
 const exe=fs.existsSync(winPs)?winPs:'powershell.exe';
 const r=spawnSync(exe,['-NoProfile','-ExecutionPolicy','Bypass','-File',helper,...pairs],{stdio:'inherit',windowsHide:true});
 if(r.error||r.status!==0)console.log('⚠ 角色立绘抠图失败（日报照常生成）',r.error?r.error.message:('exit '+r.status));
}

function html(d,cards,extra,{guideHref='',hero=null}={}){
 const wd={};
 for(const c of cards)wd[c.id]={t:c.alttitle||c.title,g:(c.tags||[]).filter(t=>t.rating>1.2).sort((a,b)=>b.rating-a.rating).slice(0,4).map(t=>t.name).join(' / '),i:c.src};
 for(const [id,v] of Object.entries(extra||{}))if(!wd[id])wd[id]=v;
 const stats=(d.stats||[]).map(s=>`<div class="stat"><b>${esc(s.n)}</b><i>${esc(s.label)}</i></div>`).join('');
 // 机器可读的作品清单：给别的 AI 读，页面上不显示
 const index=cards.map(c=>({vndb:c.id,title:c.alttitle||c.title,romaji:(c.alttitle&&c.alttitle!==c.title)?c.title:'',studio:c.developers?.[0]?.name||'',released:c.released||'',tags:(c.tags||[]).filter(t=>t.rating>1.2).sort((a,b)=>b.rating-a.rating).slice(0,5).map(t=>t.name),cover:c.src,note:c.note||''}));
 const indexJson=JSON.stringify({date:d.date,count:index.length,works:index,aliases:d.workMap||{}},null,1).replace(/</g,'\\u003c');
 const posts=d.tieba||[];
 const tieba=posts.map(x=>`<details class="post${x.warn?' warn':''}" data-tag="${esc(x.tag)}"><summary><span class="tag">${esc(x.tag)}</span><b>${withWorks(esc(x.title),d.workMap)}</b><span class="brief">${withWorks(esc(x.desc),d.workMap)}</span></summary><div class="full">${withWorks(esc(x.full||x.desc),d.workMap)}${x.id?`<a class="origin" href="https://tieba.baidu.com/p/${esc(x.id)}" target="_blank" rel="noreferrer noopener">在贴吧查看原帖 ↗</a>`:''}</div></details>`).join('');
 const topics=[...new Set(posts.map(post=>post.tag).filter(Boolean))];
  const heroCovers=(hero?.covers||cards.filter(c=>c.hasCover)).filter(c=>c.hasCover).slice(0,2);
  const castCovers=heroCovers.map((c,i)=>`<a class="cast-cover cv${i+1}" href="#work-${esc(c.id)}" tabindex="-1"><img src="${esc(c.src)}" alt=""></a>`).join('');
  const castChars=(hero?.chars||[]).slice(0,3).map((ch,i)=>`<img class="cast ${['cast-a','cast-b','cast-c'][i]}" src="chars-cut/${esc(ch.id)}.png" alt="">`).join('');
  const cast=(castCovers||castChars)?`<div class="hero-cast" aria-hidden="true">
      <span class="cast-halo"></span>${castCovers}${castChars}
      <span class="hero-seal">推し<small>OSHI</small></span>
      <span class="hero-quote">推ししか勝たん！</span>
    </div>`:'';
 const dlItems=d._dlsite||d.dlsite||[];
 const dl=dlItems.map(dlCard).join('');
 const read=(file)=>fs.readFileSync(path.join(__dirname,file),'utf8');
  const css=read('daily-anime.css');
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Galgame 日报 ${esc(d.date)}</title><style>${css}</style></head><body id="top"><div class="wrap">
  <header>
   <div class="issue-cover">
    <div class="hero-deco" aria-hidden="true">
      <span class="hero-moon"></span>
      <span class="hero-kanji">推し</span>
      <span class="hero-spark sp1">✦</span>
      <span class="hero-spark sp2">✦</span>
      <span class="hero-spark sp4">✦</span>
      <span class="hero-heart hh1">♥</span>
      <span class="hero-heart hh3">♥</span>
      <span class="hero-petal pt1"></span>
      <span class="hero-petal pt2"></span>
      <span class="hero-petal pt3"></span>
    </div>
    <div class="issue-copy">
      <span class="hero-kicker">GALGAME DAILY · ANIME EDITION</span>
      <h1 class="issue-title"><span class="t-en">Galgame</span><span class="issue-kind">日报</span></h1>
      <p><span>${esc(d.date)}</span>${d.span?`<span>覆盖 ${esc(d.span)}</span>`:''}</p>
      <div class="hero-cta-row">
        <a class="issue-link" href="#s1">翻开本期 ↓</a>
        ${guideHref?`<a class="issue-guide" href="${esc(encodeURIComponent(guideHref))}">打开作品图鉴 <span aria-hidden="true">→</span></a>`:''}
        <span class="hero-sticker">二次元全開 ★</span>
      </div>
    </div>
    ${cast}
   </div>
   ${stats?`<div class="stats">${stats}</div>`:''}
  </header>
  <nav class="topnav" aria-label="日报目录">
   <a href="#s1" data-s="s1">贴吧精选 <small>${posts.length}</small></a><a href="#s2" data-s="s2">作品资料 <small>${cards.length}</small></a><a href="#s3" data-s="s3">DLsite 新游 <small>${dlItems.length}</small></a><a href="#s4" data-s="s4">新作资讯 <small>${(d.news||[]).length}</small></a>
   <a class="totop" href="#top"><span class="totop-label">回到顶部</span> <span aria-hidden="true">↑</span></a><div class="prog" aria-hidden="true"><i id="pg"></i></div>
  </nav>
  <main>
   <section id="s1">
    <h2><span class="h-title">贴吧精选</span><em class="filter-count" id="post-count" role="status"></em></h2>
    ${tieba?`<form class="filter-bar post-filter" id="post-filter" role="search" aria-label="筛选帖子" hidden>
     <label class="query">搜索帖子<input id="post-query" type="search" placeholder="搜标题、作品名或正文" autocomplete="off"></label>
     <label>帖子类型<select id="post-topic"><option value="">全部类型</option>${topics.map(topic=>`<option value="${esc(topic)}">${esc(topic)}</option>`).join('')}</select></label>
     <button type="reset">重置</button>
    </form><div class="post-list">${tieba}</div><p id="post-empty" class="empty" hidden>没有找到符合条件的帖子。</p>`:'<div class="empty">本次无推荐</div>'}
   </section>
   <section id="s2">
    <h2><span class="h-title">作品资料</span><em>VNDB 角色立绘</em></h2>
    <div class="news">${cards.map(card).join('')||'<div class="empty">本次没有可关联的作品</div>'}</div>
   </section>
   <section id="s3">
    <h2><span class="h-title">DLsite 新游</span><em>${esc(d._dlNote||d.dlsiteNote||'')}</em></h2>
    ${dl?`<div class="news">${dl}</div>`:'<div class="empty">本次跳过或暂无新品</div>'}
   </section>
   <section id="s4">
    <h2><span class="h-title">新作资讯</span><em>BugBug${(d.news||[]).length?` · 今日 ${d.news.length} 条`:''}</em></h2>
    ${(d.news||[]).length?`<div class="news">${d.news.map(x=>newsCard(x,d.workMap)).join('')}</div>`:`<div class="empty">${esc(d.note||'本次扫描无新增作品')}</div>`}
   </section>
  </main>
  <script type="application/json" id="work-index">${indexJson}</script>
  <footer>来源 · 百度贴吧 galgame 吧、BugBug、DLsite、VNDB</footer>
 </div>
 <div id="pop" role="tooltip" hidden><img alt=""><div class="pi"><div class="pt"></div><div class="pg"></div></div></div>
 <script>
  var W=${JSON.stringify(wd).replace(/</g,'\\u003c')};
  ${read('daily-interactions.js')}
 </script>
</body></html>`;
}

async function main(){
 const dataFile=process.argv[2], outFile=process.argv[3]||path.join(ROOT,'index.html');
 const OUT_DIR=path.dirname(path.resolve(outFile));
 const COVER_DIR=path.join(OUT_DIR,'covers');
 const CHARS_DIR=path.join(OUT_DIR,'chars');
 const data=JSON.parse(fs.readFileSync(path.resolve(dataFile),'utf8'));
 // DLsite 介绍直取官网原文（含标题/标签/类型/发售日/社团补齐），不经模型；补齐后写回数据文件，邮件那边才能拿到同一份
 const dlFill=fillAll(data.dlsite||[]);
 fs.mkdirSync(COVER_DIR,{recursive:true});
 fs.mkdirSync(CHARS_DIR,{recursive:true});
 // DLsite 封面：缺 covers/dl-<RJ>.jpg 就按 RJ 从抓取记录里的 coverUrl 下载一次，失败留空不影响出报
 let dlCovers=0;
 for(const x of data.dlsite||[]){
  if(!x.rj)continue;
  const want='covers/dl-'+x.rj+'.jpg';
  const dst=path.join(OUT_DIR,want);
  if(fs.existsSync(dst)){x.cover=want;continue;}
  const rec=lookup(x.rj);
  if(!rec||!rec.coverUrl)continue;
  try{
   const r=await fetch(rec.coverUrl,{headers:{Referer:'https://www.dlsite.com/'}});
   if(!r.ok)throw new Error('封面 '+r.status);
   fs.writeFileSync(dst,Buffer.from(await r.arrayBuffer()));
   x.cover=want;dlCovers++;
   // 邮件那边从 .runtime/daily 取图，顺手存一份，取不到也不影响页面
   try{
    const mailDir=path.join(ROOT,'covers');
    if(fs.existsSync(mailDir))fs.copyFileSync(dst,path.join(mailDir,'dl-'+x.rj+'.jpg'));
   }catch(e){}
  }catch(e){console.log('DLsite 封面下载失败',x.rj,e.message);}
 }
 // DLsite 字段补齐后写回数据文件，邮件那边才拿到同一份 desc / cover
 if(dlFill.filled||dlCovers)fs.writeFileSync(path.resolve(dataFile),JSON.stringify(data,null,1),'utf8');
 const cards=[];
 for(const c of data.cards||[]){
  try{
   const v=await vn(c.vndb);if(!v)continue;
   const file=path.join(COVER_DIR,v.id+'.jpg');
   if(v.image?.url)await grab(v.image.url,file);
   // 全部女角色立绘
   const chars=[];
   const fc=await femChars(v.id,5);
   for(const ch of fc.list){
    const cf=path.join(CHARS_DIR,ch.id+'.jpg');
    try{if(!fs.existsSync(cf))await grab(ch.image.url,cf);}catch(e){}
    if(fs.existsSync(cf))chars.push({id:ch.id,name:ch.name||'',src:'chars/'+ch.id+'.jpg'});
   }
   cards.push({...v,note:c.note,src:'covers/'+v.id+'.jpg',hasCover:fs.existsSync(file),chars,charTotal:fc.total});
   await new Promise(r=>setTimeout(r,60));
  }catch(e){console.log('跳过',c.vndb,e.message);}
 }
 // 头图立绘：挑本期作品里的女主角，抠成透明 PNG 做贴纸；抠图失败只降级不阻塞
 const heroCharsAll=pickHeroChars(cards);
 makeCutouts(heroCharsAll,OUT_DIR);
 const hero={
  chars:heroCharsAll.filter(ch=>fs.existsSync(path.join(OUT_DIR,'chars-cut',ch.id+'.png'))),
  covers:cards.filter(c=>c.hasCover).slice(0,2)
 };
 // ── 资讯：补封面与 VNDB 编号，正文里提到的作品也要能悬停
 for(const n of data.news||[]){
  if(!n.vndb&&!n.cover&&n.title){
   const hit=await searchVN(n.title);
   if(hit){n.vndb=hit.id;if(!n.studio&&hit.developers?.[0])n.studio=hit.developers[0].name;}
  }
  if(n.vndb){data.workMap=data.workMap||{};if(!data.workMap[n.title])data.workMap[n.title]=n.vndb;}
 }
 const cardById=new Map(cards.map(c=>[c.id,c]));
 const texts=[...(data.tieba||[]).flatMap(x=>[x.title,x.desc,x.full]),...(data.news||[]).flatMap(x=>[x.title,x.desc,x.full])].filter(Boolean);
 const used=new Set();
 const names=Object.keys(data.workMap||{});
 for(const t of texts)for(const nm of names)if(t.includes(nm))used.add(data.workMap[nm]);
 for(const n of data.news||[])if(n.vndb)used.add(n.vndb);
 const extra={};
 for(const id of used){
  const c=cardById.get(id);
  if(c){extra[id]={t:c.alttitle||c.title,g:tagStr(c),i:'covers/'+c.id+'.jpg'};continue;}
  try{
   const v=await vn(id);if(!v)continue;
   const file=path.join(COVER_DIR,v.id+'.jpg');
   if(v.image?.url)await grab(v.image.url,file);
   if(fs.existsSync(file))extra[id]={t:v.alttitle||v.title,g:tagStr(v),i:'covers/'+v.id+'.jpg'};
  }catch(e){console.log('资讯作品资料取不到',id,e.message);}
 }
 for(const n of data.news||[])n._cover=n.cover||(n.vndb&&extra[n.vndb]?extra[n.vndb].i:'')||'';
 // ── DLsite 三日展台：当天扫到的进池子，之后两天没新品也继续展，满三天出池
 const POOL=path.join(ROOT,'dlsite-pool.json');
 const tm=String(data.date||'').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
 const today=tm?`${tm[1]}-${String(+tm[2]).padStart(2,'0')}-${String(+tm[3]).padStart(2,'0')}`:new Date().toISOString().slice(0,10);
 const dayDiff=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000);
 const normDate=s=>{const t=String(s||'');const m=t.match(/^(\d{1,2})\D(\d{1,2})$/);return m?`${today.slice(0,4)}-${String(+m[1]).padStart(2,'0')}-${String(+m[2]).padStart(2,'0')}`:t;};
 let poolItems=[];
 try{poolItems=JSON.parse(fs.readFileSync(POOL,'utf8')).items||[];}catch(e){}
 const byKey=new Map(poolItems.map(p=>[p.key,p]));
 for(const x of data.dlsite||[]){
  const key=x.rj||x.title;
  if(!key)continue;
  const old=byKey.get(key);
  const item={...old,...x,key,date:normDate(x.date||old?.date),firstSeen:old?.firstSeen||today,lastSeen:today};
  // 封面存成 RJ 名，免得第二天被同名的新图顶掉
  if(x.rj&&x.cover){
   const want='covers/dl-'+x.rj+'.jpg';
   const srcAbs=path.join(OUT_DIR,x.cover),dstAbs=path.join(OUT_DIR,want);
   if(!fs.existsSync(dstAbs)&&fs.existsSync(srcAbs)){try{fs.copyFileSync(srcAbs,dstAbs);}catch(e){}}
   if(fs.existsSync(dstAbs))item.cover=want;
  }
  byKey.set(key,item);
 }
 const kept=[...byKey.values()].filter(p=>p.firstSeen&&dayDiff(p.firstSeen,today)<3)
  .sort((a,b)=>a.firstSeen===b.firstSeen?0:(a.firstSeen<b.firstSeen?1:-1));
 fs.writeFileSync(POOL,JSON.stringify({updated:today,items:kept},null,1),'utf8');
 data._dlsite=kept.map(p=>({...p,date:normDate(p.date),day:dayDiff(p.firstSeen,today)+1}));
 data._dlNote=`今日新增 ${data._dlsite.filter(p=>p.day===1).length} 个 · 在展 ${kept.length} 个（保留 3 天）`;
 const {generate, defaultInput, defaultOutput}=require('../scripts/galgame-guide/generate.cjs');
 // 手机版：作品介绍页和日报永远输出到同一目录（OUT_DIR），不再因为 dataFile 恰好是默认路径而写到 Desktop
 const guideDir=OUT_DIR;
 const guideHref=today+' galgame作品介绍.html';
 fs.writeFileSync(path.resolve(outFile),html(data,cards,extra,{guideHref,hero}),'utf8');
 console.log('已生成',path.resolve(outFile),'| 卡片',cards.length);
 console.log('DLsite 介绍：官网原文直取，补齐 '+dlFill.filled+' 条'+(dlFill.missed.length?' | ⚠ 未匹配到抓取记录：'+dlFill.missed.join('、'):''));
 // 作品清单核对：清单条数 vs 请求条数，以及正文提到却没做卡片的编号
 const requested=(data.cards||[]).length;
 console.log('作品清单 '+cards.length+' 条 / 请求 '+requested+' 条');
 if(cards.length<requested)console.log('⚠ 有卡片被跳过（见上面「跳过 vXXX」），清单会缺这几部');
 const cardIds=new Set(cards.map(c=>c.id));
 const newsIds=new Set((data.news||[]).map(x=>x.vndb).filter(Boolean));
 const mapIds=[...new Set(Object.values(data.workMap||{}))];
 const missingCards=mapIds.filter(v=>!cardIds.has(v)&&!newsIds.has(v));
 if(missingCards.length)console.log('⚠ 正文提到但没做卡片的作品：'+missingCards.join('、'));
 // 自检：正文里出现但没登记的作品名，下次好补
 const allText=(data.tieba||[]).map(x=>[x.title,x.desc,x.full].join(' ')).join(' ');
 const quoted=[...new Set([...allText.matchAll(/《([^》]{2,40})》/g)].map(m=>m[1]))];
 const keys=Object.keys(data.workMap||{});
 const missing=quoted.filter(n=>!keys.some(k=>n.includes(k)||k.includes(n)));
 if(missing.length)console.log('⚠ 未登记的作品名（正文有下划线缺失）：'+missing.join('、'));
 try {
  const guideInput=/\.html?$/i.test(outFile) ? outFile : dataFile;
  await generate({input:guideInput, outputDir:guideDir, reportFile:path.resolve(outFile)});
 } catch (error) {
  if(guideHref)fs.writeFileSync(path.resolve(outFile),html(data,cards,extra,{hero}),'utf8');
  throw error;
 }
}

module.exports = { html, pickHeroChars, makeCutouts };
if (require.main === module) {
 main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
