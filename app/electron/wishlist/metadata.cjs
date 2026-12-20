// Provider boundary: extraction and personal notes do not depend on a catalog.
// New providers implement search(query, config, signal) -> normalized metadata[].
const normal=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'');
const {normalizeTags,previewTags}=require('./tags.cjs');
function bilingualTitle(value){
 const match=String(value||'').normalize('NFKC').match(/^(.+?)\s*\(([^()]+)\)\s*$/);
 // Search by the Japanese title, but only auto-match when BOTH names belong
 // to the same catalog entry; never silently strip an edition designation.
 return match&&/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(match[1])&&/^[\x20-\x7e]+$/.test(match[2])?[match[1].trim(),match[2].trim()]:null;
}
function matchesTitle(metadata,title){
 const names=new Set([metadata.title,...(metadata.aliases||[])].map(normal));
 return names.has(normal(title))||!!bilingualTitle(title)?.every(t=>names.has(normal(t)));
}
const plainDescription=value=>String(value||'').replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi,'$2 ($1)').replace(/\[\/?(?:b|i|u|s|quote|code)\]/gi,'').trim();
const COVER_HOSTS=new Set(['lain.bgm.tv','img.bgm.tv','t.vndb.org','s.vndb.org','img.dlsite.jp','www.bugbug.news','bugbug.news']);
function coverURL(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&COVER_HOSTS.has(u.hostname)?u.href:'';}catch{return '';}}
class Metadata {
 constructor(fetcher=globalThis.fetch){this.fetcher=fetcher;}
 async json(url,body,token,signal){
  const response=await this.fetcher(url,{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'MonsterToolbox/0.3.8 (personal wishlist)',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000),redirect:'error'});
  if(!response.ok)throw new Error('资料接口返回 HTTP '+response.status);
  return response.json();
 }
 async bangumi(query,config,signal){
  const data=await this.json('https://api.bgm.tv/v0/search/subjects?limit=5',{keyword:query,sort:'match',filter:{type:[4]}},config.bangumiToken,signal);
  return (data.data||[]).map(v=>({provider:'bangumi',id:String(v.id),title:v.name_cn||v.name,aliases:[v.name,v.name_cn,...(v.infobox||[]).filter(i=>i.key==='别名').flatMap(i=>typeof i.value==='string'?[i.value]:Array.isArray(i.value)?i.value.map(a=>a.v):[])].filter(Boolean),coverUrl:coverURL(v.images?.large||v.images?.common||''),tags:(v.tags||[]).slice(0,10).map(t=>t.name),summary:v.summary||'',releaseDate:v.date||'',url:'https://bgm.tv/subject/'+v.id}));
 }
 async vndb(query,_config,signal,id){
  if(id&&!/^v\d+$/.test(id))throw new Error('VNDB 编号无效');
  const data=await this.json('https://api.vndb.org/kana/vn',{filters:id?['id','=',id]:['search','=',bilingualTitle(query)?.[0]||query],fields:'title,alttitle,titles.title,titles.latin,aliases,description,image.url,tags.id,tags.name,tags.category,tags.rating,tags.spoiler,tags.lie,released,developers.id,developers.name,developers.original',results:5},'',signal);
  return (data.results||[]).map(v=>{
   const vndbTags=normalizeTags(v.tags),developers=[...new Map((v.developers||[]).filter(d=>/^p\d+$/.test(d.id)&&typeof d.name==='string'&&d.name.trim()).map(d=>[d.id,{id:d.id,name:d.name,original:typeof d.original==='string'?d.original:''}])).values()];
   return {provider:'vndb',id:v.id,title:v.alttitle||v.title,aliases:[v.title,v.alttitle,...(v.aliases||[]),...(v.titles||[]).flatMap(t=>[t.title,t.latin])].filter(Boolean),coverUrl:coverURL(v.image?.url||''),tags:previewTags(vndbTags),vndbTags,developers,summary:plainDescription(v.description),releaseDate:v.released==='TBA'?'待定':v.released||'',url:'https://vndb.org/'+v.id};
  });
 }
 async search(query,config,signal){
  const matches=[],errors=[];
  if(!config.bangumi&&!config.vndb)errors.push('尚未启用资料源，请在资料接口设置开启 Bangumi 或 VNDB');
  for(const provider of ['bangumi','vndb'])if(config[provider]){
   try{matches.push(...await this[provider](query,config,signal));}catch(e){if(signal?.aborted)throw e;errors.push((provider==='bangumi'?'Bangumi':'VNDB')+'：'+e.message);}
  }
  return {matches,errors};
 }
}
module.exports={Metadata,plainDescription,normal,coverURL,bilingualTitle,matchesTitle};
