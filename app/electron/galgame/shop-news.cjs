const cheerio = require('cheerio');
const {dayKey, validDay, normal, hash, text} = require('./sources.cjs');
const {plainDescription} = require('../wishlist/metadata.cjs');
const {normalizeTags, previewTags} = require('../wishlist/tags.cjs');

const DMM = 'https://dlsoft.dmm.com';
const GETCHU = 'https://www.getchu.com';
const indexFields = 'released,has_ero,extlinks.label,extlinks.url,media.medium,vns.id,vns.rtype,vns.title,vns.titles.lang,vns.titles.title,vns.released,vns.description,vns.image.thumbnail,vns.developers.name,vns.developers.original,vns.tags.id,vns.tags.name,vns.tags.rating,vns.tags.spoiler,vns.tags.lie';

function windowFor(now) {
  const from = dayKey(now).slice(0,7)+'-01';
  const to = new Date(Date.UTC(+from.slice(0,4),+from.slice(5,7)+1,0)).toISOString().slice(0,10);
  return {from,to};
}
function inWindow(date, range) {return validDay(date) && date >= range.from && date <= range.to;}
function baseTitle(title) {
  return text(title).replace(/(?:【(?:全年齢向け|DL版|予約|還元|割引)】)/g,'').replace(/\s+(?:(?:通常|豪華限定|初回限定特装|特典付き|ダウンロード)版|with\s+サウンドトラック)\s*$/i,'').trim();
}
function productURL(raw, base) {
  try {
    const u = new URL(raw,base);
    if (!['http:','https:'].includes(u.protocol) || u.username || u.password || u.port) return '';
    if (/^dlsoft\.dmm\.co(?:m|\.jp)$/.test(u.hostname) && /^\/detail\/[\w-]+\/?$/.test(u.pathname)) return 'https://'+u.hostname+u.pathname.replace(/\/?$/,'/');
    if (/^(?:www\.)?getchu\.com$/.test(u.hostname) && /\/soft\.phtml$/.test(u.pathname) && /^\d+$/.test(u.searchParams.get('id'))) return GETCHU+'/soft.phtml?id='+u.searchParams.get('id');
    if (u.hostname==='dl.getchu.com' && /^\/i\/item\d+$/.test(u.pathname)) return 'https://dl.getchu.com'+u.pathname;
  } catch {}
  return '';
}
function links($,base) {
  const found=new Map();
  $('a[href]').each((_,a)=>{
    const url=productURL($(a).attr('href'),base);
    const name=text($(a).text() || $(a).find('img').attr('alt'));
    if(url && name && !found.has(url)) found.set(url,name);
  });
  return found;
}
async function html(fetcher,url,signal) {
  const response=await fetcher(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
  if(!response.ok)throw Error('HTTP '+response.status);
  if(response.url?.includes('/not-available-in-your-region'))throw Error('商店限制当前地区访问');
  if(response.url?.includes('/age_check') || response.url?.includes('/attestation.html'))throw Error('商店要求年龄确认');
  if(response.url && new URL(response.url).hostname!==new URL(url).hostname) throw Error('来源发生跳转');
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length>8*1024*1024)throw Error('页面过大');
  const charset=bytes.toString('latin1',0,5000).match(/charset\s*=\s*["']?([\w-]+)/i)?.[1] || 'utf-8';
  return cheerio.load(new TextDecoder(charset).decode(bytes));
}
function dmmDetail($,url,range) {
  const body=text($('body').text());
  const m=body.match(/ダウンロード版配信開始日\s*(20\d\d)[/-](\d{1,2})[/-](\d{1,2})/);
  if(!m) throw Error('商品页缺少下载版配信日期');
  const released=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
  const field=k=>text($('th,dt').filter((_,x)=>text($(x).text())===k).first().next().text());
  const genre=field('ゲームジャンル') || body.match(/ゲームジャンル\s*([^]{1,100}?)(?:シリーズ|ジャンル|製品情報)/)?.[1] || '';
  const raw=text($('h1').first().text());
  if(!raw)throw Error('商品页缺少作品名');
  if(!inWindow(released,range)||/DLC|追加コンテンツ|サウンドトラック単品|体験版|乙女ゲーム/i.test(raw+' '+genre)||
      !/ADV|ノベル|アドベンチャー|恋愛|美少女/i.test(genre))return null;
  const studio=field('メーカー') || body.match(/メーカー\s+(.{1,90}?)\s*ダウンロード版対応OS/)?.[1] || '';
  const title=baseTitle(raw);
  const adult=new URL(url).hostname==='dlsoft.dmm.co.jp' && /18禁|18歳未満購入禁止|R-?18/i.test(field('年齢指定')||field('対象年齢')||raw);
  return {id:'shop-'+hash('DMM|'+normal(title)+'|'+normal(studio)).slice(0,24),title,studio,released,
    tags:[genre],summary:text($('meta[name=description]').attr('content')),coverUrl:$('meta[property="og:image"]').attr('content')||'',
    romance:/恋愛|純愛/.test(genre),adult:adult,versions:[{name:'下载版',adult}],offers:[{shop:'DMM',url,label:raw,date:released}]};
}
async function dmmDirect(base,fetcher,signal,range) {
  const products=new Map();
  const failures=[];
  await Promise.all(['/list/?reserve=only&sort=ranking','/list/?sort=date'].map(async list=>{
    try{
      const $=await html(fetcher,base+list,signal);
      const rows=[...links($,base)].filter(([url])=>url.startsWith(base+'/detail/'));
      if(!rows.length)throw Error('列表无可核实商品，可能需要验证');
      for(const [url,name] of rows)products.set(url,name);
    }catch(e){signal.throwIfAborted();failures.push(e.message);}
  }));
  if(!products.size)throw Error(failures[0]);
  const items=[],errors=[]; const urls=[...products.keys()];
  for(let i=0;i<urls.length;i+=3){
    signal.throwIfAborted();
    await Promise.all(urls.slice(i,i+3).map(async url=>{
      try{const row=dmmDetail(await html(fetcher,url,signal),url,range);if(row)items.push(row);}
      catch(e){signal.throwIfAborted();errors.push(e.message);}
    }));
  }
  if(errors.length===urls.length && urls.length)throw Error('商品详情读取失败：'+errors[0]);
  return {items,partial:!!(errors.length||failures.length),note:'官网预定及新着首页'+(failures.length?'（部分列表未读到）':'')+(errors.length?'，'+errors.length+' 个商品详情未读到':'')};
}
async function getchuMonths(fetcher,signal,range) {
  const months=await Promise.all([range.from,range.to].map(async month=>{
    const query='?genre=pc_soft&year='+month.slice(0,4)+'&month='+Number(month.slice(5,7));
    for(const path of ['/all/month_title.html','/nall/month_title.html']){
      try {
        const $=await html(fetcher,GETCHU+path+query,signal);
        if(!$('title').text().includes(month.slice(0,4)+'年'+Number(month.slice(5,7))+'月'))throw Error('月表月份不一致');
        const rows=[],digital=[];
        $('.category_pc_b a.black[href]').each((_,a)=>{
          const url=productURL($(a).attr('href'),GETCHU);
          const title=text($(a).clone().children().remove().end().text()).replace(/\s*\([^()]*\)\s*$/,'').trim();
          if(!url||!title||/Nintendo Switch|PlayStation|PS[45]版/i.test(title))return;
          rows.push([url,title]);
          if(!/(?:ダウンロード版|DL版|Steam版)/i.test(title)||/カード|同梱|パッケージ|特装|限定版|乙女ゲーム|体験版|追加コンテンツ/i.test(title))return;
          const heading=$(a).closest('.category_pc_b').prevAll('.category_pc_t').first().text();
          const date=heading.match(/(20\d\d)年(\d{1,2})月(\d{1,2})日/);
          if(!date)return;
          const released=[date[1],date[2].padStart(2,'0'),date[3].padStart(2,'0')].join('-');
          if(!inWindow(released,range))return;
          const studio=text($(a).text()).match(/\(([^()]*)\)\s*$/)?.[1]||'';
          const name=baseTitle(title.replace(/[【（(]?(?:ダウンロード版|DL版|Steam版)[】）)]?$/i,''));
          const img=$(a).closest('.product').find('img[src]').first().attr('src');
          digital.push({id:'shop-'+hash('Getchu|'+normal(name)+'|'+normal(studio)).slice(0,24),title:name,studio,released,
            coverUrl:img?new URL(img,GETCHU).href:'',romance:/恋愛|純愛/.test(title),adult:false,
            versions:[{name:/Steam/i.test(title)?'Steam':'下载版',adult:false}],offers:[{shop:'Getchu',url,label:'官网数字版月表',date:released}]});
        });
        return {rows,digital,publicOnly:path.startsWith('/nall')};
      }catch(e){signal.throwIfAborted();if(path.startsWith('/nall'))return {error:e.message,rows:[]};}
    }
  }));
  if(months.every(m=>m.error))throw Error(months[0].error);
  return {digital:months.flatMap(m=>m.digital||[]),rows:new Map(months.flatMap(m=>m.rows)),note:months.map((m,i)=>(i?range.to:range.from).slice(0,7)+' '+(m.error?'月表未读到（'+m.error+'）':m.publicOnly?'官网全年龄月表':'官网 PC 月表')).join(' · ')};
}
async function releases(sources,filter,signal) {
  const rows=new Map();
  for(let page=1;;page++){
    const data=JSON.parse(await sources.request('https://api.vndb.org/kana/release',{method:'POST',signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({filters:filter,fields:indexFields,sort:'id',results:100,page})}));
    if(!Array.isArray(data.results)||typeof data.more!=='boolean'||(data.more&&!data.results.length))throw Error('商店索引分页无效');
    const count=rows.size;
    for(const r of data.results){if(!/^r\d+$/.test(r.id))throw Error('商店索引编号无效');rows.set(r.id,r);}
    if(!data.more)return [...rows.values()];
    if(rows.size===count)throw Error('商店索引分页重复');
  }
}
function makeWork(v,r,offers) {
  const tags=normalizeTags(v.tags);
  if(tags.some(t=>!t.lie && t.rating>0 && t.nameEn==='Otome Game'))return null;
  return {id:v.id,title:v.titles?.find(t=>t.lang==='ja')?.title||v.title,studio:(v.developers||[]).map(d=>d.original||d.name).join('、'),
    released:r.released,adult:r.has_ero===true,romance:tags.some(t=>!t.lie&&t.rating>0&&t.spoiler===0&&/\bromance\b/i.test(t.nameEn)&&!/^no romance/i.test(t.nameEn)),
    summary:plainDescription(v.description),tags:previewTags(tags),coverUrl:v.image?.thumbnail||'',
    versions:[{name:r.extlinks.some(l=>/^https?:\/\/store\.steampowered\.com\/app\/\d+/.test(l.url))?'Steam':'下载版',adult:r.has_ero===true}],offers};
}
function combine(target,row) {
  for(const offer of row.offers) if(!target.offers.some(x=>x.url===offer.url&&x.date===offer.date&&x.label===offer.label))target.offers.push(offer);
  for(const version of row.versions) {
    const old=target.versions.find(v=>v.name===version.name);
    if(old)old.adult ||= version.adult;else target.versions.push({...version});
  }
  if(row.released<target.released)target.released=row.released;
  target.adult ||= row.adult;target.romance ||= row.romance;
  target.summary ||= row.summary;target.coverUrl ||= row.coverUrl;
}
async function scanShops(sources,fetcher,now,signal) {
  const range=windowFor(now), notes={}, items=[], excluded=new Set();
  const [general,adult,getchu]=await Promise.allSettled([dmmDirect(DMM,fetcher,signal,range),
    dmmDirect('https://dlsoft.dmm.co.jp',fetcher,signal,range),getchuMonths(fetcher,signal,range)]);
  const storefronts=[general,adult];
  signal.throwIfAborted();
  const table=getchu.status==='fulfilled'?getchu.value.rows:new Map();
  const dmmRows=storefronts.flatMap(r=>r.status==='fulfilled'?r.value.items:[]);
  notes.DMM=storefronts.map((r,i)=>(i?'FANZA':'DMM GAMES')+' '+(r.status==='fulfilled'?r.value.note:'官网未读到（'+r.reason.message+'）')).join(' · ');
  notes.Getchu=getchu.status==='fulfilled'?getchu.value.note:'官网月表未读到（'+getchu.reason.message+'）';
  const base=['and',['released','>=',range.from],['released','<=',range.to],['official','=',1],['lang','=','ja'],
    ['or',...['win','mac','lin'].map(p=>['platform','=',p])],['vn','=', ['and',['olang','=','ja'],['released','>=',range.from],['released','<=',range.to]]]];
  let indexOk=false;
  try{
    const indexed=await releases(sources,[...base,['or',['extlink','=','getchu'],['extlink','=','getchudl']]],signal);
    const digital=await releases(sources,[...base,['or',['medium','=','in'],['extlink','=','steam']]],signal);
    const refs=new Map();
    for(const r of indexed)for(const v of r.vns.filter(v=>v.rtype==='complete'&&inWindow(v.released,range))){
      const urls=r.extlinks.map(l=>productURL(l.url)).filter(url=>url.startsWith(GETCHU+'/'));
      refs.set(v.id,new Set([...(refs.get(v.id)||[]),...urls]));
    }
    for(const r of digital)for(const v of r.vns.filter(v=>v.rtype==='complete'&&inWindow(v.released,range))){
      const offers=[];
      for(const l of r.extlinks){const url=productURL(l.url);if(!url)continue;
        if(url.includes('dlsoft.dmm.')||url.includes('dl.getchu.com/'))
          offers.push({shop:url.includes('dmm.')?'DMM':'Getchu',label:'下载版商品（VNDB 索引）',date:r.released,url});
      }
      const officialName=v.titles?.find(t=>t.lang==='ja')?.title||v.title;
      const refUrls=new Set(refs.get(v.id)||[]);
      for(const [url,title] of table)if(normal(baseTitle(title))===normal(officialName))refUrls.add(url);
      for(const url of refUrls)offers.push({shop:'Getchu',url,label:table.has(url)?'官网月表作品（数字版日期据 VNDB）':'作品资料（数字版日期据 VNDB）',date:r.released});
      if(offers.length){const work=makeWork(v,r,offers);if(work)items.push(work);else for(const offer of offers)excluded.add(offer.url);}
    }
    indexOk=true;
  }catch(e){signal.throwIfAborted();notes.index='VNDB 数字版索引未读到：'+e.message;}
  for(const shop of ['Getchu','DMM'])if(indexOk)notes[shop]+=' · 已核对 VNDB 商店索引';
  if(!indexOk && storefronts.every(r=>r.status==='rejected') && !getchu.value?.digital?.length)throw Error(Object.values(notes).join('；'));
  const groups=new Map();
  for(const row of [...items,...dmmRows,...(getchu.value?.digital||[])]){
    if(row.offers.some(o=>excluded.has(o.url)))continue;
    const known=groups.get(row.id)||[...groups.values()].find(old=>(!/^v\d+$/.test(old.id)||!/^v\d+$/.test(row.id)) && (old.offers.some(o=>row.offers.some(n=>n.url===o.url)) ||
      (normal(old.title)===normal(row.title)&&old.studio&&normal(old.studio)===normal(row.studio)&&old.released===row.released)));
    if(known)combine(known,row);else groups.set(row.id,row);
  }
  return {...range,updatedAt:now,notes,incompleteIndex:!indexOk,incompleteDirect:storefronts.some(r=>r.status==='rejected'||r.value.partial)||getchu.status==='rejected'||/全年龄|未读到/.test(notes.Getchu),items:[...groups.values()].sort((a,b)=>a.released.localeCompare(b.released))};
}
module.exports={scanShops,baseTitle,dmmDetail,windowFor,productURL};

