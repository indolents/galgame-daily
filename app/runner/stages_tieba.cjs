// 贴吧阶段：扫描列表 → 标题初筛 → 抓正文 → 逐帖判读（全部纯 Node + DeepSeek）
const fs = require('node:fs');
const path = require('node:path');
const { RUNTIME, APP, readJSON, writeJSON, cnDate, fmtCn } = require('./config.cjs');
const tieba = require('./tieba.cjs');
const { sleep } = require('./deepseek.cjs');

const SCHED = path.join(RUNTIME, 'schedule');
const PROMPTS = require(path.join(APP, 'electron', 'tracker', 'prompts.cjs'));

const DAY = 86400000;
const FILES = {
  checkpoint: path.join(SCHED, 'scan-checkpoint.json'),
  recommended: path.join(SCHED, 'recommended.json'),
  list: path.join(SCHED, 'scan-list.json'),
  title: path.join(SCHED, 'title-decisions.json'),
  posts: path.join(SCHED, 'scan-posts.json'),
  judged: path.join(SCHED, 'judge-results.json'),
};

async function runScan(log) {
  const now = Date.now();
  const cp = readJSON(FILES.checkpoint, {});
  const lastScan = Number(cp.lastScan) || 0;
  const recommended = new Set(readJSON(FILES.recommended, { ids: [] }).ids || []);
  const start = lastScan ? lastScan - DAY : now - 3 * DAY;   // 扫描起点 = 上轮时间 − 24h
  const matureUntil = now - DAY;                              // 本轮推荐上界 = 现在 − 24h
  const info = {
    accountConnected: false, modelCalls: 0,
    since: new Date(start).toISOString(), until: new Date(now).toISOString(),
    matureUntil: new Date(matureUntil).toISOString(), pages: [], error: null, checkpointKept: false,
  };
  const posts = [], seen = new Set();
  try {
    for (let page = 1; page <= 25; page++) {
      const list = await tieba.listPage(page);
      info.pages.push({ page, count: list.posts.length });
      if (!list.posts.length) break;
      let fresh = 0;
      for (const p of list.posts) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        if (!p.isTop && p.createdAt >= start) fresh++;
        posts.push({ id: p.id, title: p.title, createdAt: p.createdAt, replies: p.replies, isTop: !!p.isTop, known: recommended.has(p.id) });
      }
      if (page > 1 && fresh === 0) break;
    }
  } catch (e) { info.error = e.message || String(e); }

  const ok = !info.error && posts.some(p => !p.isTop);
  // 注意：scan-checkpoint.json 不在这里推进，等整轮日报成功生成后由 runner 统一写入，
  // 中途失败（比如余额不足）下一次可原窗重跑，不会丢 2 天。
  if (!ok) info.checkpointKept = true;

  const candidates = ok ? posts.filter(p => !p.isTop && !p.known && p.createdAt >= start && p.createdAt <= matureUntil)
    .sort((a, b) => b.createdAt - a.createdAt) : [];

  // 只保留本轮扫描需要的新列表文件（与 Electron 版同格式）
  writeJSON(FILES.list, { ...info, posts });
  writeJSON(path.join(SCHED, 'mobile-window.json'), {
    startedAt: now, scannedAt: now, lastScan: lastScan || null, since: start, sinceISO: new Date(start).toISOString(),
    matureUntil, matureUntilISO: new Date(matureUntil).toISOString(), scanOk: ok, scanError: info.error,
    candidates: candidates.map(p => ({ id: p.id, title: p.title, createdAt: p.createdAt, replies: p.replies })),
  });
  log(`[scan] ${ok ? '成功' : '失败' + (info.error ? '：' + info.error : '')}；窗口 ${fmtCn(start)} ~ ${fmtCn(matureUntil)}；抓到 ${posts.length} 帖（${info.pages.length} 页），候选 ${candidates.length} 条（已知 ${posts.filter(p => p.known).length} 条已去重）`);
  return { ok, error: info.error, since: start, matureUntil, scannedAt: now, candidates, scanned: candidates.length, totalPosts: posts.length };
}

async function filterTitles(llm, candidates, { batchSize = 24, log = () => {} } = {}) {
  const decisions = new Map();
  const chunks = [];
  for (let i = 0; i < candidates.length; i += batchSize) chunks.push(candidates.slice(i, i + batchSize));
  for (let ci = 0; ci < chunks.length; ci++) {
    let pending = chunks[ci].map(p => ({ id: p.id, title: p.title }));
    for (let round = 0; round < 3 && pending.length; round++) {
      const items = pending.map(p => ({ id: p.id, title: p.title }));
      const prompt = `${PROMPTS.TITLE_PROMPT}\n\n帖子列表（共 ${items.length} 条）：${JSON.stringify(items)}\n只输出 JSON 对象：{"decisions":[{"id":"原帖子ID","decision":"skip或read或unsure","reason":"简短理由"}]}。本批共 ${items.length} 条，必须按原 ID 逐一判断，每个 ID 恰好出现一次，不合并、不遗漏、不改写 ID。`;
      const out = await llm.json({ system: PROMPTS.SYSTEM_PROMPT, user: prompt, maxTokens: 4096, label: `title-${ci + 1}-${round + 1}` });
      const rows = Array.isArray(out.decisions) ? out.decisions : [];
      const wanted = new Set(items.map(x => x.id));
      for (const r of rows) {
        if (!r || !wanted.has(String(r.id))) continue;
        const d = String(r.decision || '').toLowerCase();
        const norm = d === 'read' ? 'read' : d === 'skip' ? 'skip' : (d === 'unsure' || d === 'uncertain') ? 'unsure' : '';
        if (!norm) continue;
        if (!decisions.has(String(r.id))) decisions.set(String(r.id), { id: String(r.id), decision: norm, reason: String(r.reason || '').slice(0, 200) });
      }
      pending = pending.filter(p => !decisions.has(p.id));
      if (pending.length && round < 2) log(`[title] 第 ${ci + 1} 批缺 ${pending.length} 条，补判一次`);
    }
    for (const p of pending) decisions.set(p.id, { id: p.id, decision: 'unsure', reason: '标题初筛模型未给出有效判断，按 unsure 处理' });
    log(`[title] 第 ${ci + 1}/${chunks.length} 批完成`);
  }
  const list = candidates.map(p => decisions.get(p.id) || { id: p.id, decision: 'unsure', reason: '缺判断' });
  writeJSON(FILES.title, { generatedAt: Date.now(), decisions: list });
  const counts = { read: 0, skip: 0, unsure: 0 };
  for (const d of list) counts[d.decision]++;
  log(`[title] 初筛完成：read ${counts.read} / unsure ${counts.unsure} / skip ${counts.skip}`);
  return { decisions: list, counts };
}

async function fetchPosts(ids, { log = () => {}, onProgress, existing = [] } = {}) {
  const out = existing.filter(p => ids.includes(p.id));
  const have = new Set(out.map(p => p.id));
  const file = FILES.posts;
  for (let i = 0; i < ids.length; i++) {
    if (have.has(ids[i])) { log(`[fetch] ${i + 1}/${ids.length} ${ids[i]} 已抓过，复用`); continue; }
    const row = await tieba.fetchPost(ids[i]);
    out.push(row);
    writeJSON(file, { generatedAt: Date.now(), posts: out });
    if (row.error) log(`[fetch] ${i + 1}/${ids.length} ${row.id} 失败：${row.error}`);
    else log(`[fetch] ${i + 1}/${ids.length} ${row.id} 《${row.title.slice(0, 24)}》 ${row.floors.length} 层/${row.pageCount} 页`);
    if (onProgress) onProgress(i + 1, ids.length);
  }
  return out;
}

function buildDigest(post, { maxChars = 5200, floorChars = 260 } = {}) {
  const lines = [];
  let used = 0, shown = 0;
  for (const f of post.floors) {
    const t = String(f.text || '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
    const cut = t.length > floorChars ? t.slice(0, floorChars) + '…' : t;
    const line = `#${f.n}${f.op ? '[楼主]' : ''} ${cut}`;
    if (used + line.length > maxChars && shown >= 8) break;
    lines.push(line); used += line.length; shown++;
  }
  const rest = post.floors.length - shown;
  if (rest > 0) lines.push(`…（其余 ${rest} 层略）`);
  return lines.join('\n');
}

const JUDGE_SCHEMA = `\n\n同时按日报需要的格式给出字段：\n- tag：仅推荐时必填，只能取 "避雷"、"评价"、"推荐"、"新作" 之一（避雷=提醒别踩坑/负面提醒；评价=玩后评价、吐槽、剧情讨论；推荐=安利或求推荐；新作=新作消息、发售动态）\n- warn：仅推荐时，布尔值；避雷或带明确警示时 true，否则 false/省略\n- desc：仅推荐时，一句话摘要，30 字以内，不重复标题\n- full：仅推荐时，完整介绍 2-4 句，说清讲了哪部作品、什么内容或观点，不编造\n- works：标题和正文中提到的具体 galgame 作品（含求推荐帖里回复点名的作品）数组，格式 [{"name":"中文常用名或帖中写法","jp":"日文原名（知道就写，不确定留空）"}]，不要收录只提到题材没点名作品的；没有就 []\n只输出 JSON 对象，不要 Markdown：{"id":"帖子ID","decision":"recommend 或 skip","reason":"简短理由","tag":"","warn":false,"desc":"","full":"","works":[]}`;

function normalizeJudge(post, obj) {
  if (!obj || typeof obj !== 'object') throw new Error('空结果');
  if (String(obj.id) !== String(post.id)) throw new Error('id 不一致：' + obj.id);
  const decision = obj.decision === 'recommend' ? 'recommend' : obj.decision === 'skip' ? 'skip' : '';
  if (!decision) throw new Error('decision 非法：' + obj.decision);
  const res = { id: String(post.id), decision, reason: String(obj.reason || '').slice(0, 300) };
  if (decision === 'recommend') {
    const tags = ['避雷', '评价', '推荐', '新作'];
    res.tag = tags.includes(obj.tag) ? obj.tag : '评价';
    res.warn = !!obj.warn || res.tag === '避雷';
    res.desc = String(obj.desc || '').trim().slice(0, 80) || String(obj.full || obj.reason || '').trim().slice(0, 40);
    res.full = String(obj.full || '').trim().slice(0, 800) || res.desc;
    res.works = Array.isArray(obj.works) ? obj.works.map(w => ({
      name: String(w?.name || '').trim().slice(0, 60), jp: String(w?.jp || '').trim().slice(0, 80),
    })).filter(w => w.name || w.jp) : [];
  }
  return res;
}

async function judgePosts(llm, fetched, titleDecisions, { concurrency = 3, log = () => {} } = {}) {
  const titleMap = new Map(titleDecisions.map(d => [d.id, d]));
  const existing = readJSON(FILES.judged, { results: [] });
  const done = new Map((existing.results || []).map(r => [r.id, r]));
  const queue = [];
  for (const post of fetched) {
    if (post.error || !post.floors.length) {
      done.set(post.id, { id: post.id, decision: 'error', reason: '正文抓取失败：' + (post.error || '0 层有效楼层'), error: true });
      continue;
    }
    if (done.has(post.id) && !done.get(post.id).error) continue;
    queue.push(post);
  }
  let idx = 0;
  let finished = 0;
  async function worker(wid) {
    while (idx < queue.length) {
      const post = queue[idx++];
      const td = titleMap.get(post.id);
      const unsureNote = td?.decision === 'unsure' ? '\n注意：本帖初筛时为 unsure（标题信息不足），请重点看前 10 楼；前 10 楼仍看不出主旨则 skip。' : '';
      const digest = buildDigest(post);
      const prompt = `${PROMPTS.CONTENT_PROMPT}${JUDGE_SCHEMA}\n${unsureNote}\n帖子数据：${JSON.stringify({ id: post.id, title: post.title, readFloors: post.floors.length, floorsText: digest })}\n只输出 JSON 对象。`;
      let result = null, lastErr = null;
      for (let attempt = 0; attempt < 3 && !result; attempt++) {
        try {
          const out = await llm.json({ system: PROMPTS.SYSTEM_PROMPT, user: prompt, maxTokens: 2048, label: `judge-${post.id}` });
          result = normalizeJudge(post, out);
        } catch (e) {
          lastErr = e;
          if (e.fatal) throw e;
          log(`[judge] ${post.id} 第 ${attempt + 1} 次失败：${String(e.message).slice(0, 100)}`);
          await sleep(1200);
        }
      }
      if (!result) result = { id: post.id, decision: 'error', reason: '模型判读失败：' + (lastErr?.message || ''), error: true };
      done.set(post.id, result);
      writeJSON(FILES.judged, { generatedAt: Date.now(), results: [...done.values()] });
      finished++;
      log(`[judge] ${finished}/${queue.length} ${post.id} → ${result.decision}${result.tag ? '·' + result.tag : ''}`);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length || 1)) }, (_, i) => worker(i)));
  const results = fetched.map(p => done.get(p.id)).filter(Boolean);
  return results;
}

module.exports = { runScan, filterTitles, fetchPosts, judgePosts, buildDigest, FILES, SCHED };
