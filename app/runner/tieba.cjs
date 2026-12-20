// 纯 Node / 纯 HTTP 抓贴吧（不依赖 Electron）
// 列表接口与正文接口都在这里；正文匿名直连可读（2026-12 实测）。
const crypto = require('node:crypto');
const path = require('node:path');
const { APP } = require('./config.cjs');

const { readList } = require(path.join(APP, 'electron', 'tracker', 'tieba-list.cjs'));
const { parseModernPost } = require(path.join(APP, 'electron', 'tieba', 'modern.cjs'));
const { textOnly } = require(path.join(APP, 'electron', 'tracker', 'content.cjs'));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const HOST = 'https://tieba.baidu.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let lastRequestAt = 0;
let intervalMs = 1200;
function setIntervalMs(n) { intervalMs = Math.max(300, Number(n) || 1200); }
async function throttle() {
  const wait = intervalMs - (Date.now() - lastRequestAt);
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}

let tbsCache = { value: '', at: 0 };
async function getTbs(force = false) {
  if (!force && tbsCache.value && Date.now() - tbsCache.at < 10 * 60 * 1000) return tbsCache.value;
  try {
    const r = await fetch(HOST + '/dc/common/tbs', { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': UA } });
    const j = await r.json();
    tbsCache = { value: j.tbs || '', at: Date.now() };
  } catch { tbsCache = { value: '', at: Date.now() }; }
  return tbsCache.value;
}

async function listPage(page, signal) {
  await throttle();
  return readList((url, options) => fetch(url, options), page, signal);
}

async function pagePc(id, pn, signal) {
  const tbs = await getTbs();
  const send = async tb => {
    await throttle();
    const body = { kz: String(id), pn, r: 0, lz: 0, mark_type: 0, back: 0, session_request_times: pn };
    const data = { ...body, tbs: tb, subapp_type: 'pc', _client_type: 20 };
    const canonical = Object.keys(data).sort().map(k => k + '=' + String(data[k])).join('');
    data.sign = crypto.createHash('md5').update(canonical + '36770b1f34c9bbf2e7d1a99d2b82fa9e').digest('hex');
    const r = await fetch(HOST + '/c/f/pb/page_pc', {
      method: 'POST', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest', 'User-Agent': UA,
        Referer: `${HOST}/p/${id}`,
      },
      body: new URLSearchParams(Object.entries(data).map(([k, v]) => [k, String(v)])).toString(),
    });
    if (!r.ok) throw new Error(`贴吧正文接口失败（HTTP ${r.status}）`);
    const text = await r.text();
    try { return JSON.parse(text); } catch { throw new Error('贴吧正文接口返回非 JSON（可能触发安全验证）'); }
  };
  let j = await send(tbs);
  // tbs 过期/缺失时刷新重试一次
  const code = j.error_code ?? j.errno ?? j.no ?? 0;
  if (Number(code) !== 0) {
    const fresh = await getTbs(true);
    if (fresh && fresh !== tbs) j = await send(fresh);
  }
  return j;
}

// 模拟 tracker/content.cjs：累计到 50 条有文字的楼层或帖尾
async function fetchPost(id, { maxFloors = 50, maxPages = 15 } = {}) {
  const floors = [];
  let pageCount = 1, title = '', forum = '', filtered = 0;
  try {
    for (let pn = 1; pn <= maxPages; pn++) {
      const raw = await pagePc(id, pn);
      const page = parseModernPost(raw, pn);
      if (String(page.forum).replace(/吧$/, '').toLowerCase() !== 'galgame') throw new Error('帖子不属于 galgame 吧');
      title = title || page.title; forum = page.forum; pageCount = page.pageCount;
      const seen = new Set(floors.map(f => f.id));
      let added = 0;
      for (const f of page.floors) {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        const text = textOnly(f.html);
        if (!text) { filtered++; continue; }
        floors.push({ id: f.id, n: f.number, op: !!f.isOp, text });
        added++;
        if (floors.length >= maxFloors) break;
      }
      if (floors.length >= maxFloors) break;
      if (pn >= pageCount) break;
      if (!added && pn > 1) break;
    }
    return { id: String(id), title, forum, floors, pageCount, validFloors: floors.length, filtered, error: null };
  } catch (e) {
    return { id: String(id), title, forum, floors, pageCount, validFloors: floors.length, filtered, error: e.message || String(e) };
  }
}

module.exports = { listPage, fetchPost, setIntervalMs, getTbs };
