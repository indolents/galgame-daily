const {dayKey, validDay, normal} = require('./sources.cjs');

const {normalizeTags, previewTags} = require('../wishlist/tags.cjs');
const {plainDescription} = require('../wishlist/metadata.cjs');

async function query(sources, filters, fields, signal, route='vn') {
  const rows = new Map();
  for (let page = 1; ; page++) {
    const body = await sources.request('https://api.vndb.org/kana/'+route, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, signal,
      body: JSON.stringify({filters, fields, sort: 'id', results: 100, page})
    });
    const result = JSON.parse(body);
    if (!Array.isArray(result.results) || typeof result.more !== 'boolean') {
      throw new Error('VNDB 返回的分页格式有误');
    }
    const previousSize = rows.size;
    for (const row of result.results) {
      if (!(route === 'vn' ? /^v\d+$/ : /^r\d+$/).test(row.id)) throw new Error('VNDB 作品编号无效');
      rows.set(row.id, row);
    }
    if (!result.more) return [...rows.values()];
    if (rows.size === previousSize) throw new Error('VNDB 分页重复');
  }
}

async function scanVndbNews(sources, now, signal) {
  const today = dayKey(now);
  const from = today.slice(0, 7) + '-01';
  const to = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) + 1, 0)).toISOString().slice(0, 10);
  const filters = ['and', ['olang', '=', 'ja'], ['released', '>=', from], ['released', '<=', to]];
  const rows = await query(sources, filters,
    'title,titles.lang,titles.title,released,description,image.thumbnail,image.url,developers.name,developers.original,tags.id,tags.name,tags.rating,tags.spoiler,tags.lie', signal);
  const digital = ['and', ['vn', '=', filters], ['official', '=', 1], ['lang', '=', 'ja'],
    ['or', ...['win','mac','lin'].map(p => ['platform', '=', p])],
    ['or', ['medium', '=', 'in'], ['extlink', '=', 'steam']]];
  const releases = await query(sources, digital, 'vns.id,vns.rtype,media.medium,extlinks.url,has_ero', signal, 'release');
  const versionsByWork = new Map();
  for (const release of releases) {
    const steam = release.extlinks?.some(link => /^https?:\/\/store\.steampowered\.com\/app\/\d+/.test(link.url));
    if (!steam && !release.media?.some(m => m.medium === 'in')) continue;
    for (const vn of release.vns || []) {
      if (vn.rtype !== 'complete') continue;
      const versions = versionsByWork.get(vn.id) || new Map();
      const channel = steam ? 'Steam' : '下载版';
      versions.set(channel, versions.get(channel) === true || release.has_ero === true);
      versionsByWork.set(vn.id, versions);
    }
  }
  const items = [];
  for (const row of rows) {
    if (!validDay(row.released) || row.released < from || row.released > to) continue;
    const tags = (row.tags || []).filter(t => t.rating > 0 && !t.lie && t.spoiler === 0).map(t => t.name);
    if (tags.includes('Otome Game')) continue;
    const romance = tags.some(t => /\bromance\b/i.test(t) && !/no romance/i.test(t));
    const versions = versionsByWork.get(row.id);
    if (!versions) continue;
    items.push({coverUrl:row.image?.thumbnail || row.image?.url || '', summary:plainDescription(row.description),
      tags:previewTags(normalizeTags(row.tags)), versions:[...versions].map(([name,adult])=>({name,adult})), id: row.id, title: row.titles?.find(t => t.lang === 'ja')?.title || row.title,
      studio: (row.developers || []).map(d => d.original || d.name).join('、'),
      released: row.released, romance, adult: [...versions.values()].includes(true)});
  }
  items.sort((a,b) => a.released.localeCompare(b.released) || a.title.localeCompare(b.title));
  return {from, to, items, updatedAt: now};
}

function sameNews(game, item) {
  if (game.vndb?.id && /^v\d+$/.test(item.id)) return game.vndb.id === item.id;
  return game.releaseDate === item.released && normal(game.title) === normal(item.title);
}

function archivedWorks(history,snapshot) {
  return {...history,...Object.fromEntries((snapshot?.items || []).map(item=>[item.id,item]))};
}

function storeCalendar(data, next, shop=false) {
  const historyKey=shop?'shopCalendar':'vndbCalendar', snapshotKey=shop?'shopNews':'vndbNews';
  const history=archivedWorks(data[historyKey],data[snapshotKey]);
  if(shop && (next.incompleteIndex || next.incompleteDirect)){
    const current=new Set(next.items.map(r=>r.id));
    const retained=(data.shopNews?.items||[]).filter(r=>!current.has(r.id) && r.released>=next.from && r.released<=next.to &&
      (/^v\d+$/.test(r.id)?next.incompleteIndex:next.incompleteDirect) &&
      !next.items.some(n=>n.offers.some(o=>r.offers.some(old=>old.url===o.url))));
    next.items.push(...retained.map(r=>({...r,cachedAt:r.cachedAt||data.shopNews.updatedAt})));
    next.items.sort((a,b)=>a.released.localeCompare(b.released));
  }
  data[historyKey]=Object.fromEntries(Object.entries(history).filter(([id,item])=>
    item.released<next.from || data.appointments[id]));
  data[snapshotKey]=next;
}

function projectNews(data,records) {
  const works=archivedWorks(data.vndbCalendar,data.vndbNews);
  const shops=archivedWorks(data.shopCalendar,data.shopNews);
  const included=records.filter(r=>r.source==='bugbug' && (!r.newsFilter || r.newsFilter.status==='included'));
  const aliases=new Map(), offersByBug=new Map(), shopRows=new Map();
  const shopItems=Object.values(shops).sort((a,b)=>Number(/^v\d+$/.test(b.id))-Number(/^v\d+$/.test(a.id)));
  for(const work of shopItems){
    const existing=works[work.id] || (!/^v\d+$/.test(work.id) && Object.values(works).find(v=>
      (v.offers?.some(o=>work.offers.some(n=>n.url===o.url)) || (normal(v.title)===normal(work.title) && v.released===work.released && (!v.studio||!work.studio||normal(v.studio)===normal(work.studio))))));
    const canonical=existing?.id||work.id;
    const duplicate=existing?.offers && existing.id!==work.id;
    const merged={...work,...existing,released:duplicate?existing.released:work.released,cover:existing?.cover||work.cover,summary:existing?.summary||work.summary,
      adult:!!(work.adult||existing?.adult),romance:!!(work.romance||existing?.romance),offers:duplicate?existing.offers:work.offers};
    works[canonical]=merged;
    const bug=included.find(r=>sameNews(r,merged));
    if(bug)offersByBug.set(bug.id,merged);
    const id=bug?.id||canonical;
    if(work.id!==id)aliases.set(work.id,id);
    shopRows.set(work.id,{...merged,id,vndbId:/^v\d+$/.test(canonical)?canonical:bug?.vndb?.id});
  }
  for(const item of Object.values(works)){
    const bug=included.find(r=>sameNews(r,item));
    if(bug)aliases.set(item.id,bug.id);
  }
  const since=data.config.newsSince;
  const calendar=Object.values(works).filter(item=>!aliases.has(item.id) && validDay(item.released) &&
    (!since||item.released>=since||data.appointments[item.id]));
  const shopNews=data.shopNews && {...data.shopNews,items:data.shopNews.items.filter(item=>!since||item.released>=since).map(item=>shopRows.get(item.id))};
  const vndbNews=supplementView(data.vndbNews,included,since);
  if(vndbNews)vndbNews.items=vndbNews.items.map(item=>works[item.id]);
  return {aliases,shopNews,vndbNews,vndbCalendar:calendar,records:records.map(r=>{
    const shop=offersByBug.get(r.id);
    return shop?{...r,offers:shop.offers,digitalDate:shop.released,cover:r.cover||shop.cover}:r;
  })};
}

function reconcileReservations(data) {
  if(!Object.keys(data.appointments).some(id=>/^(v\d+$|shop-)/.test(id)))return;
  const {aliases}=projectNews(data,Object.values(data.records));
  for(const [id,target] of aliases){
    const old=data.appointments[id];
    if(!old)continue;
    data.appointments[target] ||= {...old,id:target};
    delete data.appointments[id];
  }
}
function supplementView(snapshot, records, since) {
  if (!snapshot) return null;
  const news = records.filter(r => r.source === 'bugbug' && (!r.newsFilter || r.newsFilter.status === 'included'));
  return {...snapshot, items: snapshot.items.filter(item => (!since || item.released >= since) &&
    !news.some(r => sameNews(r,item)))};
}

module.exports = {scanVndbNews, supplementView, projectNews, storeCalendar, reconcileReservations};
