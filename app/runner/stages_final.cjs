// 汇总 daily-data.json → 生成日报网页 → 核对系列 → 核实/补跑作品介绍页
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { APP, RUNTIME, OUT, LOGS, readJSON, writeJSON, cnDate, fmtCn } = require('./config.cjs');

const RUNTIME_DATA = path.join(RUNTIME, 'daily-data.json');

function runNode(args, { cwd = APP, timeoutMs = 30 * 60 * 1000, log = () => {}, tag = 'node' } = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, GALGAME_MOBILE: '1' }, windowsHide: true });
    let out = '', err = '', done = false;
    const timer = setTimeout(() => { if (!done) { try { child.kill(); } catch { } log(`[${tag}] 超时 ${Math.round(timeoutMs / 60000)} 分钟，已终止`); } }, timeoutMs);
    const onChunk = s => { for (const line of s.split('\n')) { const t = line.trim(); if (t) log(`[${tag}] ${t}`); } };
    child.stdout.on('data', b => { const s = b.toString(); out += s; onChunk(s); });
    child.stderr.on('data', b => { const s = b.toString(); err += s; onChunk(s); });
    child.on('error', e => { clearTimeout(timer); if (done) return; done = true; resolve({ ok: false, code: -1, output: out + err, error: e.message }); });
    child.on('close', code => { clearTimeout(timer); if (done) return; done = true; resolve({ ok: code === 0, code, output: out + err, error: code === 0 ? '' : (err.trim().split('\n').pop() || '退出码 ' + code) }); });
  });
}

function assembleDaily({ window: win, tieba, fetched, titleCounts, newsStage, works, dlsite, now = Date.now() }) {
  const cd = cnDate(now);
  const spanA = cnDate(win.since), spanB = cnDate(win.matureUntil);
  const span = `${spanA.m}.${String(spanA.d).padStart(2, '0')}–${spanB.m}.${String(spanB.d).padStart(2, '0')}`;

  const postById = new Map(fetched.map(p => [p.id, p]));
  const judged = tieba.judged || [];
  const recs = judged.filter(r => r.decision === 'recommend' && postById.has(r.id));
  const tiebaItems = recs.map(r => {
    const p = postById.get(r.id);
    const item = { id: r.id, tag: r.tag || '评价' };
    if (r.warn) item.warn = true;
    item.title = p.title; item.desc = r.desc || ''; item.full = r.full || r.desc || '';
    return item;
  });

  // 作品名汇总：贴吧推荐帖提到的 + 资讯文章提到的，一起走 VNDB 解析
  const tiebaWorks = [];
  for (const r of recs) for (const w of r.works || []) tiebaWorks.push(w);
  const newsItems = (newsStage.news || []).filter(n => !n._failed);
  const newsWorks = [];
  for (const n of newsItems) for (const w of n._works || []) newsWorks.push(w);
  const allWorks = [...tiebaWorks, ...newsWorks];
  const resolved = works.resolved || [];
  const workMap = { ...(works.workMap || {}) };
  const tiebaKeys = new Set();
  for (const w of tiebaWorks) { if (w.name) tiebaKeys.add(w.name); if (w.jp) tiebaKeys.add(w.jp); }
  const cards = resolved.filter(v => (v.from || []).some(n => tiebaKeys.has(n))).map(v => ({ vndb: v.vndb }));

  // 资讯条目：补 vndb（来自文章主要作品的解析结果；查不到留空让 build-daily 按标题搜一次）
  const news = newsItems.map(n => {
    let vndb = '';
    for (const w of n._works || []) {
      const hit = workMap[w.name] || (w.jp ? workMap[w.jp] : '');
      if (hit) { vndb = hit; break; }
    }
    return { title: n.title, studio: n.studio || '', date: n.date || '', vndb, url: n.url || '', tags: n.tags || [], desc: n.desc || '', full: n.full || '' };
  });

  const stats = [
    { n: String(titleCounts.total ?? win.candidates.length), label: '主题扫描' },
    { n: String(fetched.length), label: '细读帖子' },
    { n: String(fetched.reduce((s, p) => s + (p.floors?.length || 0), 0)), label: '有效楼层' },
    { n: String(tiebaItems.length), label: '值得一看' },
    { n: String(cards.length), label: '关联作品' },
    { n: String(dlsite.items.length), label: 'DLsite 新品' },
  ];

  const notes = [];
  if (!win.scanOk) notes.push(`贴吧扫描失败：${win.scanError || '未知错误'}`);
  else if (!win.candidates.length) notes.push('贴吧本轮没有新帖（候选 0 条）');
  const fetchErr = fetched.filter(p => p.error || !p.floors.length);
  if (fetchErr.length) notes.push(`正文抓取失败 ${fetchErr.length} 帖（${fetchErr.map(p => p.id).join('、')}），未写入日报`);
  const judgeErr = judged.filter(r => r.error);
  if (judgeErr.length) notes.push(`模型判读失败 ${judgeErr.length} 帖：${judgeErr.map(r => r.id).join('、')}`);
  if (win.scanOk && win.candidates.length && !recs.length) notes.push('贴吧本轮没有符合标准的推荐帖');
  if (newsStage.hubList && !newsStage.hubList.ok) notes.push(`BugBug 扫描失败：${newsStage.hubList.error || '未知错误'}`);
  const newsFailed = (newsStage.news || []).filter(n => n._failed);
  if (newsFailed.length) notes.push(`资讯处理失败 ${newsFailed.length} 篇：${newsFailed.map(n => String(n.title).slice(0, 20)).join('、')}`);
  if (!news.length && !newsFailed.length) notes.push('本轮无新作资讯' + (newsStage.usedBacklog ? '（存量全文已用完）' : ''));
  if (dlsite.skipped) notes.push('DLsite 距上次扫描不足 24 小时，本轮跳过');
  else if (!dlsite.ok) notes.push(`DLsite 扫描失败：${dlsite.error || '未知错误'}`);

  const data = {
    date: `${cd.y}.${cd.m}.${cd.d} ${cd.dow}`,
    span,
    stats,
    tiebaNote: `全部 ${tiebaItems.length} 条 · 点开看详情`,
    tieba: tiebaItems,
    cards,
    workMap,
    dlsite: dlsite.items,
    news,
    note: notes.join('；'),
  };
  return { data, recs, tiebaItems, news, cards, span, date: cd, notes, unresolved: works.unresolved || [] };
}

async function buildAll({ iso, span, log = () => {} }) {
  const outDir = OUT;
  fs.mkdirSync(outDir, { recursive: true });
  const report = path.join(outDir, `${iso} galgame日报.html`);
  const guide = path.join(outDir, `${iso} galgame作品介绍.html`);
  const build = async () => runNode([path.join(RUNTIME, 'build-daily.cjs'), RUNTIME_DATA, report], { log, tag: 'build', timeoutMs: 25 * 60 * 1000 });
  let b = await build();
  if (!fs.existsSync(report)) {
    log('[build] 日报 HTML 没生成，重试一次');
    b = await build();
  }
  const reportOk = fs.existsSync(report);
  const warns = (b.output || '').split('\n').map(s => s.trim()).filter(s => s.startsWith('⚠'));
  if (reportOk && warns.some(w => /有卡片被跳过|作品清单 \d+ 条 \/ 请求 (\d+) 条/.test(w) && /有卡片被跳过/.test(w))) {
    log('[build] 有卡片被跳过，重试一次');
    b = await build();
  }
  // G2：作品介绍页由 build-daily 末尾内联调用生成，但失败时不会阻止日报写出，必须核实
  let guideOk = false, guideMsg = '';
  if (reportOk) {
    const fresh = () => fs.existsSync(guide) && fs.statSync(guide).mtimeMs >= fs.statSync(report).mtimeMs - 1000;
    guideOk = fresh();
    if (!guideOk) {
      log('[guide] 作品介绍页缺失或早于日报，直接调用 generate.cjs 补跑');
      const g = await runNode([path.join(APP, 'scripts', 'galgame-guide', 'generate.cjs'), report, outDir], { log, tag: 'guide', timeoutMs: 30 * 60 * 1000 });
      guideOk = fresh();
      guideMsg = g.output || g.error || '';
    }
  }
  let seriesOut = '';
  try {
    const s = await runNode([path.join(RUNTIME, 'check-series.cjs')], { log, tag: 'series', timeoutMs: 5 * 60 * 1000 });
    seriesOut = s.output || '';
  } catch (e) { seriesOut = '系列核对失败：' + e.message; log('[series] ' + e.message); }
  return { report, guide, reportExists: reportOk, guideExists: guideOk, reportOutput: b.output || '', guideOutput: guideMsg, seriesOut, warns };
}

module.exports = { assembleDaily, buildAll, runNode, RUNTIME_DATA };
