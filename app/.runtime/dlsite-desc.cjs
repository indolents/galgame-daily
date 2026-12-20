// DLsite 卡片介绍：直接取官网作品紹介（schedule-hub/hub.json 的 records[].original），不经模型。
// 只负责三件事：去掉更新通知/促销样板句、按句子截断到 2-3 句、缺字段时用抓取结果补齐。
// 用法：const {fillAll,clean,descOf}=require('./dlsite-desc.cjs')
const fs=require('node:fs');
const HUB=require('node:path').join(__dirname,'schedule-hub','hub.json');

const TYPE={ACN:'动作',SLN:'模拟',RPG:'RPG',DNV:'数字小说',ADV:'冒险',STG:'射击',TBL:'桌游',PZL:'解谜',QLV:'问答',ETC:'其他'};

// 整句丢弃的样板：版本更新、下载/替换指引、促销、外部链接
const DROP=[
 /https?:\/\//,
 /※/,
 /アップデート|バージョン|ver\.?\s?\d|修正パッチ|修正データ|不具合|差し替え|再ダウンロード|お手数ですが|下記URL|DLして|ダウンロード(?:して|はこちら|ください)/,
 /セール|割引|クーポン|キャンペーン|ポイント(?:還元|2倍|アップ)|無料配布|発売記念|お得|円\(税込\)|価格/,
 /^[【\[（(]?\s*お知らせ/,
];

function squash(raw){
 return String(raw||'')
  .replace(/\r/g,'')
  .replace(/[\u00a0\u3000]/g,' ')
  .replace(/<[^>]{1,20}>/g,' ')
  .replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'")
  .replace(/\s*\n\s*/g,' ')
  .replace(/ {2,}/g,' ')
  .trim();
}

function clean(raw){
 const text=squash(raw);
 if(!text)return '';
 // 按句末标点切；保留标点
 const parts=text.split(/(?<=[。！!？?…」』）\)])/);
 const kept=[];
 let len=0;
 for(const part of parts){
  const s=part.trim();
  if(s.length<3)continue;
  if(DROP.some(re=>re.test(s)))continue;
  kept.push(s);
  len+=s.length;
  if(len>=150||kept.length>=3)break;
 }
 let out=kept.join('').replace(/^[\s▼■◆●○★☆・\-—─=＿_♪※>＞]+/,'').replace(/\s+$/,'');
 if(!out)return '';
 // 单句过长就截到句读处
 if(out.length>190){
  const cut=out.slice(0,190);
  const m=cut.match(/^[\s\S]*[。！!？?…」』）\)]/);
  out=(m?m[0]:cut.replace(/[、，,\s][^、，,\s]*$/,''))+'…';
 }
 return out;
}

function descOf(record){
 const text=clean(record&&record.original);
 if(text.length>=20)return text;
 const tags=(record&&record.tags||[]).slice(0,5);
 if(tags.length)return tags.join(' / ');
 return (record&&TYPE[record.gameType])||'';
}

function index(){
 const hub=JSON.parse(fs.readFileSync(HUB,'utf8'));
 const byId=new Map(),byTitle=new Map();
 for(const r of Object.values(hub.records||{})){
  if(!r||r.source!=='dlsite')continue;
  if(r.id)byId.set(r.id,r);
  if(r.title)byTitle.set(r.title,r);
 }
 return {byId,byTitle};
}

function lookup(key,{hubIndex}={}){
 if(!key)return null;
 const idx=hubIndex||index();
 return idx.byId.get(String(key).toUpperCase())||idx.byTitle.get(key)||null;
}

// 就地补全 data.dlsite 里缺的字段；已有 desc 不覆盖（兼容手写）
function fillAll(items,{hubIndex}={}){
 const list=Array.isArray(items)?items:[];
 if(!list.length)return {filled:0,missed:[]};
 const idx=hubIndex||index();
 let filled=0;const missed=[];
 for(const it of list){
  if(!it||typeof it!=='object')continue;
  const r=(it.rj&&idx.byId.get(String(it.rj).toUpperCase()))||(it.title&&idx.byTitle.get(it.title));
  if(!r){missed.push(it.rj||it.title||'?');continue;}
  const before=JSON.stringify([it.desc,it.tags,it.type,it.date,it.studio,it.title,it.rj,it.url]);
  if(!it.desc){const d=descOf(r);if(d)it.desc=d;}
  if(!Array.isArray(it.tags)||!it.tags.length)it.tags=(r.tags||[]).slice(0,6);
  if(!it.title&&r.title)it.title=r.title;
  if(!it.rj&&r.id)it.rj=r.id;
  if(!it.type&&r.gameType)it.type=TYPE[r.gameType]||r.gameType;
  if(!it.date&&r.releaseDate)it.date=r.releaseDate;
  if(!it.studio&&r.studio)it.studio=r.studio;
  if(!it.url&&it.rj)it.url=`https://www.dlsite.com/maniax/work/=/product_id/${it.rj}.html`;
  if(JSON.stringify([it.desc,it.tags,it.type,it.date,it.studio,it.title,it.rj,it.url])!==before)filled++;
 }
 return {filled,missed};
}

module.exports={clean,descOf,fillAll,index,lookup,TYPE};

if(require.main===module){
 // 自检：node .runtime/dlsite-desc.cjs [RJ...]
 const rjs=process.argv.slice(2);
 const idx=index();
 const targets=rjs.length?rjs.map(id=>idx.byId.get(id.toUpperCase())).filter(Boolean):[...idx.byId.values()].slice(-8);
 for(const r of targets){
  const d=descOf(r);
  const bad=[/※/.test(d)&&'含※',/https?:\/\//.test(d)&&'含链接',/アップデート/.test(d)&&'含更新通'].filter(Boolean).join(',');
  console.log([r.id,d.length+'字',(r.original||'').length+'→'+d.length,bad||'干净',d.slice(0,1)].join(' | '));
 }
}
