// 作品名 → VNDB 编号：只认 VNDB 搜索标题/原标题完全对得上的条目，猜不到就列清单，绝不硬挂
const path = require('node:path');
const { RUNTIME, readJSON, writeJSON } = require('./config.cjs');
const { sleep } = require('./deepseek.cjs');

const API = 'https://api.vndb.org/kana/vn';
const CACHE_FILE = path.join(RUNTIME, 'vndb-cache.json');
let cache = readJSON(CACHE_FILE, { search: {}, byId: {} });
let cacheDirty = 0;
let lastCall = 0;

async function vndbPost(payload) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = 320 - (Date.now() - lastCall);
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(30000) });
      if (r.status === 429) { await sleep(4000 * (attempt + 1)); continue; }
      if (!r.ok) throw new Error('VNDB HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (attempt === 4) throw e;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw new Error('VNDB 请求失败');
}

const FIELDS = 'id,title,alttitle,released,developers.name,image.url,tags.name,tags.rating,tags.category';
async function search(q) {
  const key = String(q || '').trim();
  if (!key) return [];
  if (cache.search[key]) return cache.search[key];
  const j = await vndbPost({ filters: ['search', '=', key], fields: FIELDS, results: 12 });
  const rows = (j.results || []).map(v => ({ id: v.id, title: v.title || '', alttitle: v.alttitle || '' }));
  cache.search[key] = rows; cacheDirty++;
  return rows;
}
async function byId(id) {
  if (!/^v\d+$/.test(String(id))) return null;
  if (cache.byId[id]) return cache.byId[id];
  const j = await vndbPost({ filters: ['id', '=', id], fields: FIELDS, results: 1 });
  const v = j.results?.[0] || null;
  if (v) cache.byId[id] = { id: v.id, title: v.title || '', alttitle: v.alttitle || '' };
  cacheDirty++;
  return cache.byId[id];
}
function flushCache() {
  if (cacheDirty) { writeJSON(CACHE_FILE, cache); cacheDirty = 0; }
}

const norm = s => String(s || '').normalize('NFKC').toLowerCase()
  .replace(/[\s\u3000~～〜・·\-–—:：!！?？'"“”「」『』\[\]［］()（）《》〈〉,，.。、;；&＆]/g, '');

// 精确命中优先；否则允许「标题以查询词开头」（如 サクラノ詩 → サクラノ詩－櫻の森の上を舞う－），
// 多个前缀命中时取标题最短的那部（公共名/系列简称兜底指向最早本体，不指向 Append/FD）。
function exactHit(rows, query) {
  const k = norm(query);
  if (!k) return null;
  const exact = rows.find(r => norm(r.title) === k || norm(r.alttitle) === k);
  if (exact) return exact;
  if (k.length < 2) return null;
  const pref = rows.filter(r => norm(r.title).startsWith(k) || norm(r.alttitle).startsWith(k));
  if (!pref.length) return null;
  pref.sort((a, b) => Math.min(norm(a.title).length, norm(a.alttitle).length) - Math.min(norm(b.title).length, norm(b.alttitle).length));
  return pref[0];
}

// works: [{name, jp}]  →  {resolved:[{vndb,title,alttitle,aliases}], unresolved:[...], workMap}
async function resolveWorks(llm, works, { log = () => {} } = {}) {
  const inputs = [];
  const seenInput = new Set();
  for (const w of works) {
    const name = String(w?.name || '').trim(), jp = String(w?.jp || '').trim();
    if (!name && !jp) continue;
    const key = norm(name) + '|' + norm(jp);
    if (seenInput.has(key)) continue;
    seenInput.add(key); inputs.push({ name, jp });
  }
  const resolvedByVndb = new Map();   // vndb id -> {vndb,title,alttitle,aliases:Set,from:[]}
  const unresolved = [];
  const pending = [];

  async function tryQueries(item, queries) {
    const tried = item.tried || (item.tried = []);
    for (const q of queries) {
      if (!q || tried.includes(q)) continue;
      tried.push(q);
      let rows = [];
      try { rows = await search(q); } catch (e) { log(`[works] VNDB 搜索失败 ${q}：${e.message}`); continue; }
      const hit = exactHit(rows, q);
      if (hit) return { hit, query: q };
    }
    return null;
  }
  function accept(item, hit, query) {
    const v = resolvedByVndb.get(hit.id) || { vndb: hit.id, title: hit.title, alttitle: hit.alttitle, aliases: new Set(), from: [] };
    for (const a of [item.name, item.jp, query, hit.alttitle, hit.title]) {
      if (a && String(a).trim().length >= 2) v.aliases.add(String(a).trim());
    }
    v.from.push(item.name || item.jp);
    resolvedByVndb.set(hit.id, v);
    item.resolvedTo = hit.id;
  }

  // 第一轮：用已有名字直接搜
  for (const item of inputs) {
    const hit = await tryQueries(item, [item.jp, item.name].filter(Boolean));
    if (hit) accept(item, hit.hit, hit.query); else pending.push(item);
    flushCache();
  }
  log(`[works] 直接命中 ${inputs.length - pending.length}/${inputs.length}，剩余 ${pending.length} 个用模型猜日文原名`);

  // 第二轮：让模型给出日文原名候选（批量，每批 15 个）
  for (let i = 0; i < pending.length; i += 15) {
    const batch = pending.slice(i, i + 15);
    let queriesMap = new Map();
    try {
      const out = await llm.json({
        system: '你是 Galgame 作品名对照助手，熟悉中文圈译名、日文原名、英文标题与 VNDB 数据库。只输出要求 JSON。',
        user: `下面是从百度贴吧帖子里摘出的 Galgame 作品名（中文译名/简称/日文名），请写出它们在 VNDB 上对应的日文原名（或英文官方标题）搜索用关键词候选，最多 3 个，按可能性从高到低；这是用于去 https://vndb.org 搜索的关键词，不确定就给空数组，不要编造不存在的作品，也不要把别的作品安上去。\n输入：${JSON.stringify(batch.map(b => b.name || b.jp))}\n只输出 JSON 对象：{"results":[{"name":"输入的名字原文","queries":["候选1","候选2"]}]}`,
        maxTokens: 2500, label: 'works-guess',
      });
      for (const r of out.results || []) queriesMap.set(String(r.name), Array.isArray(r.queries) ? r.queries.map(String) : []);
    } catch (e) { log(`[works] 猜测日文原名失败：${e.message}`); }
    for (const item of batch) {
      const guesses = queriesMap.get(item.name || item.jp) || [];
      const hit = await tryQueries(item, guesses);
      if (hit) { accept(item, hit.hit, hit.query); log(`[works] 命中 ${item.name || item.jp} → ${hit.hit.id}（${hit.hit.alttitle || hit.hit.title}）via「${hit.query}」`); }
      else {
        unresolved.push({ name: item.name, jp: item.jp, tried: item.tried || [], candidates: [] });
        log(`[works] 查不到：${item.name || item.jp}（试过：${(item.tried || []).join(' / ')}）`);
      }
      flushCache();
    }
  }

  const resolved = [...resolvedByVndb.values()].map(v => ({ vndb: v.vndb, title: v.title, alttitle: v.alttitle, aliases: [...v.aliases], from: v.from }));
  const workMap = {};
  for (const v of resolved) for (const a of v.aliases) if (!workMap[a]) workMap[a] = v.vndb;
  const result = { generatedAt: Date.now(), resolved, unresolved, workMap };
  writeJSON(path.join(RUNTIME, 'works-resolved.json'), result);
  log(`[works] 解析完成：${resolved.length} 部作品 / ${Object.keys(workMap).length} 个别名，未解决 ${unresolved.length} 个`);
  return result;
}

module.exports = { resolveWorks, search, byId, norm, flushCache };
