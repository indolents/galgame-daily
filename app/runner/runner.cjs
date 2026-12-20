#!/usr/bin/env node
// Galgame 日报 · 手机本地版总控
// 用法：node runner.cjs [--force]（--force 忽略 2 天一次的门槛；--fresh 强制重新扫描，不复用未完成窗口）
const fs = require('node:fs');
const path = require('node:path');
const { RUNTIME, OUT, LOGS, readJSON, writeJSON, ensureDirs, loadConfig, cnDate, fmtCn } = require('./config.cjs');
const { DeepSeek } = require('./deepseek.cjs');
const tiebaStages = require('./stages_tieba.cjs');
const newsStages = require('./stage_news.cjs');
const { resolveWorks } = require('./stage_works.cjs');
const finalStages = require('./stages_final.cjs');
const { sendDailyMail } = require('./mail.cjs');

const SCHED = path.join(RUNTIME, 'schedule');
const FLAGS = new Set(process.argv.slice(2));
const FORCE = FLAGS.has('--force');
const FRESH = FLAGS.has('--fresh');

function checkNode() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 18 || typeof fetch !== 'function') throw new Error('Node 版本过低（需要 18+，当前 ' + process.versions.node + '）');
}

function groupBy(arr, keyFn) {
  const m = new Map();
  for (const x of arr) { const k = keyFn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}

function makeSummary({ window, tieba, titleDecisions, fetched, newsStage, dlsite, resolved, assembled, result, mailRes, nextRound, cfg, llm, iso }) {
  const L = [];
  const data = assembled.data;
  const st = Object.fromEntries(data.stats.map(s => [s.label, s.n]));
  L.push(`Galgame 日报 · ${iso}（覆盖 ${data.span}，扫描窗口 ${fmtCn(window.since)} ~ ${fmtCn(window.matureUntil)}）`);
  L.push(`主题扫描 ${st['主题扫描']} ｜ 细读 ${st['细读帖子']} ｜ 有效楼层 ${st['有效楼层']} ｜ 值得一看 ${st['值得一看']} ｜ 关联作品 ${st['关联作品']} ｜ DLsite 新增 ${st['DLsite 新品']}`);
  L.push('');
  // 贴吧推荐按 tag 分组
  const groups = groupBy(data.tieba, x => x.tag);
  for (const tag of ['推荐', '评价', '新作', '避雷']) {
    const list = groups.get(tag) || [];
    if (!list.length) continue;
    L.push(`【${tag}】${list.length} 条`);
    for (const x of list) L.push(`- ${x.title}${x.warn ? '（注意）' : ''}：${x.desc}${x.full && x.full !== x.desc ? ' ' + x.full : ''}`);
    L.push('');
  }
  if (!data.tieba.length) { L.push('贴吧：本轮无推荐。'); L.push(''); }

  L.push(`Galgame 资讯（${data.news.length} 篇；全文翻译见页面）：`);
  for (const n of data.news) {
    const status = (n.tags || [])[0] || '';
    L.push(`- ${n.title}（${n.studio || '会社未注明'}，${n.date || '日期未定'}，${status}）：${n.desc || ''} ${(n.tags || []).slice(1).join('/')}`);
  }
  if (!data.news.length) L.push('- 本轮无新作资讯');
  L.push('');

  L.push(`DLsite 新品：${dlsite.skipped ? '距上次扫描不足 24 小时，本轮跳过' : dlsite.items.length ? dlsite.items.map(x => x.rj).join('、') : '无新增'}（介绍为官网原文，已自动补齐进页面）`);
  L.push('');

  // 跳过项
  const dec = titleDecisions.decisions || [];
  const skipByTitle = dec.filter(d => d.decision === 'skip');
  const unsure = dec.filter(d => d.decision === 'unsure');
  const skipAfter = (tieba.judged || []).filter(r => r.decision === 'skip' && unsure.some(u => u.id === r.id));
  const errCount = (tieba.judged || []).filter(r => r.error).length;
  L.push(`跳过项：标题初筛 skip ${skipByTitle.length} 条；初筛 uncertain ${unsure.length} 条中细读后仍判 skip ${skipAfter.length} 条${skipAfter.length ? '（' + skipAfter.map(r => r.id + '：' + r.reason).join('；') + '）' : ''}${errCount ? '；判读失败 ' + errCount + ' 条' : ''}${nextRound ? `；发帖晚于本轮上界、留给下一轮 ${nextRound} 条` : ''}`);
  L.push('');

  // 未挂卡
  const un = assembled.unresolved || [];
  if (un.length) {
    L.push(`未挂卡作品（${un.length} 个，VNDB 查不到，宁缺毋滥）：`);
    for (const u of un) L.push(`- ${u.name || u.jp}（试过：${(u.tried && u.tried.length ? u.tried.join(' / ') : '无候选')}）`);
  } else L.push('未挂卡作品：无（所有提到的作品都查到了 VNDB 编号）');
  L.push('');

  const warnList = (result.warns || []).filter(w => w.includes('⚠'));
  if (warnList.length) { L.push('生成自检警告：'); for (const w of warnList) L.push('- ' + w); L.push(''); }
  if (data.note) { L.push('备注：' + data.note); L.push(''); }

  L.push(`文件位置：${result.report}`);
  L.push(`作品介绍页：${result.guide}（${result.guideExists ? '已生成' : '生成失败'}；${assembled.cards.length} 部日报作品 / ${assembled.cards.length} 个卡片）`);
  L.push(`邮件：${mailRes.ok ? '已发送' : mailRes.skipped ? '未开启/跳过（' + (mailRes.reason || '') + '）' : '发送失败（' + (mailRes.error || '') + '）'}`);
  L.push(llm.summary());
  return L.join('\n');
}

async function main() {
  checkNode();
  ensureDirs();
  const cfg = loadConfig();
  const now = Date.now();
  const cd = cnDate(now);
  const iso = cd.iso;
  const logFile = path.join(LOGS, `run-${iso}.log`);
  const log = (msg) => {
    const line = `[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${msg}`;
    console.log(line);
    try { fs.appendFileSync(logFile, line + '\n', 'utf8'); } catch { }
  };

  // 2 天一轮的门槛（cron 每天 18:00 调，脚本自己判断距上次成功是否满 44 小时）
  const last = readJSON(path.join(RUNTIME, 'last-success.json'), {});
  if (!FORCE && last.at && now - last.at < cfg.minIntervalHours * 3600 * 1000) {
    log(`距上次成功仅 ${((now - last.at) / 3600000).toFixed(1)} 小时（< ${cfg.minIntervalHours}h），本轮跳过。要强制运行加 --force`);
    return 0;
  }

  const llm = new DeepSeek(cfg);
  log(`========== 开始 ${iso} ${cd.dow} ==========`);
  log(`模型 ${cfg.model}，Node ${process.versions.node}，金额/用量记录见 logs/llm.log`);

  const windowFile = path.join(SCHED, 'mobile-window.json');
  const savedWindow = readJSON(windowFile, null);
  let window = null;
  if (!FRESH && savedWindow && savedWindow.scanOk && (!last.at || savedWindow.startedAt > last.at)) {
    window = savedWindow;
    window.scannedAt = window.scannedAt || window.startedAt;
    log(`复用上次未完成的窗口（${fmtCn(window.since)} ~ ${fmtCn(window.matureUntil)}，${window.candidates.length} 条候选）`);
  } else {
    const s = await tiebaStages.runScan(log);
    window = readJSON(windowFile, { startedAt: now, scannedAt: now, since: s.since, matureUntil: s.matureUntil, scanOk: s.ok, scanError: s.error, candidates: s.candidates });
    window.scannedAt = s.scannedAt || now;
  }

  // ---------- A. 贴吧 ----------
  let titleDecisions = { decisions: [], counts: { read: 0, skip: 0, unsure: 0 } }, fetched = [], tieba = { judged: [] };
  if (window.scanOk && window.candidates.length) {
    const titleFile = tiebaStages.FILES.title;
    const savedTitle = readJSON(titleFile, null);
    if (savedTitle && Number(savedTitle.generatedAt) >= Number(window.startedAt) - 5000 && savedTitle.decisions?.length === window.candidates.length) {
      titleDecisions = savedTitle;
      log(`[title] 复用已生成的初筛结果（${savedTitle.decisions.length} 条）`);
    } else {
      const r = await tiebaStages.filterTitles(llm, window.candidates, { batchSize: cfg.titleBatch, log });
      titleDecisions = { generatedAt: Date.now(), decisions: r.decisions, counts: r.counts };
    }
    const counts = { read: 0, skip: 0, unsure: 0 };
    for (const d of titleDecisions.decisions) counts[d.decision]++;
    const ids = titleDecisions.decisions.filter(d => d.decision !== 'skip').map(d => d.id);
    log(`[title] 需要抓正文 ${ids.length} 帖（read ${counts.read} / unsure ${counts.unsure} / skip ${counts.skip}）`);
    const oldPosts = readJSON(tiebaStages.FILES.posts, null);
    const existing = oldPosts && oldPosts.generatedAt >= window.startedAt - 5000 ? oldPosts.posts || [] : [];
    fetched = await tiebaStages.fetchPosts(ids, { log, existing });
    const judged = await tiebaStages.judgePosts(llm, fetched, titleDecisions.decisions, { concurrency: cfg.concurrency, log });
    const okCount = judged.filter(r => !r.error && r.decision === 'recommend').length;
    log(`[judge] 完成：推荐 ${okCount} / 总 ${judged.length}`);
    tieba = { judged };
    writeJSON(path.join(RUNTIME, 'mobile-tieba.json'), { generatedAt: Date.now(), counts, fetched, judged });
  } else if (window.scanOk) {
    log('[scan] 窗口内没有候选帖（或全部已推荐过），贴吧部分为空');
  } else {
    log('[scan] 贴吧列表抓取失败：' + (window.scanError || '未知错误'));
  }

  // ---------- B/C. 情报 + DLsite ----------
  const newsCache = path.join(RUNTIME, `mobile-news-${iso}.json`);
  let newsStage = !FRESH ? readJSON(newsCache, null) : null;
  if (newsStage && newsStage.iso === iso) log('[news] 复用今日已完成的资讯抓取/翻译结果');
  else {
    log('[news] 开始 BugBug 扫描与翻译…');
    newsStage = await newsStages.scanAndBuildNews(llm, { log });
    newsStage.iso = iso;
    writeJSON(newsCache, newsStage);
  }
  const dlCache = path.join(RUNTIME, `mobile-dlsite-${iso}.json`);
  let dlsite = !FRESH ? readJSON(dlCache, null) : null;
  if (dlsite && dlsite.iso === iso) log('[dlsite] 复用今日已完成的 DLsite 扫描结果');
  else {
    dlsite = await newsStages.scanDlsite({ log });
    dlsite.iso = iso;
    writeJSON(dlCache, dlsite);
  }

  // ---------- E. 作品名反查 ----------
  const recs = (tieba.judged || []).filter(r => r.decision === 'recommend');
  const worksInput = [];
  for (const r of recs) for (const w of r.works || []) worksInput.push(w);
  for (const n of newsStage.news || []) for (const w of n._works || []) worksInput.push(w);
  log(`[works] 待解析作品名 ${worksInput.length} 个…`);
  const works = await resolveWorks(llm, worksInput, { log });

  // ---------- 写 daily-data.json ----------
  const assembled = finalStages.assembleDaily({ window, tieba: { judged: tieba.judged || [] }, fetched, titleCounts: { total: window.candidates.length }, newsStage, works, dlsite, now });
  writeJSON(finalStages.RUNTIME_DATA, assembled.data);
  log(`[daily] daily-data.json 已写入：贴吧 ${assembled.data.tieba.length} 条 / 资讯 ${assembled.data.news.length} 篇 / 卡片 ${assembled.data.cards.length} / workMap ${Object.keys(assembled.data.workMap).length}`);

  // ---------- F/G/G2. 生成网页、系列核对、作品介绍页 ----------
  const result = await finalStages.buildAll({ iso, span: assembled.data.span, log });
  if (!result.reportExists) { log('[build] 日报 HTML 生成失败，本轮不记为成功，下次可继续重试'); return 1; }

  // ---------- 成功后才推进状态 ----------
  writeJSON(tiebaStages.FILES.checkpoint, { lastScan: window.scannedAt || window.startedAt, updatedAt: new Date().toISOString() });
  const recIds = assembled.recs.map(r => r.id);
  const recFile = tiebaStages.FILES.recommended;
  const recSet = new Set([...(readJSON(recFile, { ids: [] }).ids || []), ...recIds]);
  writeJSON(recFile, { ids: [...recSet] });
  writeJSON(path.join(RUNTIME, 'mobile-run.json'), { iso, completed: true, at: Date.now() });

  // 下一轮被 matureUntil 挡下的新帖数量（给回复用）
  const listFile = readJSON(tiebaStages.FILES.list, { posts: [] });
  const nextRound = (listFile.posts || []).filter(p => !p.isTop && !p.known && p.createdAt > window.matureUntil).length;

  // ---------- H. 邮件（可选） ----------
  const mailRes = cfg.mail && cfg.mail.enabled ? await sendDailyMail({ data: assembled.data, result, iso, log }) : { ok: false, skipped: true, reason: 'config.mail.enabled 未开启' };

  const summary = makeSummary({ window, tieba: { judged: tieba.judged || [] }, titleDecisions, fetched, newsStage, dlsite, resolved: works, assembled, result, mailRes, nextRound, cfg, llm, iso });
  writeJSON(path.join(RUNTIME, 'last-success.json'), { at: Date.now(), iso, report: result.report, guide: result.guide, guideExists: result.guideExists });
  fs.writeFileSync(path.join(OUT, `summary-${iso}.txt`), summary + '\n', 'utf8');
  fs.writeFileSync(path.join(OUT, 'latest-summary.txt'), summary + '\n', 'utf8');
  log(`========== 完成 ${iso} ==========`);
  console.log('\n' + summary + '\n');
  return 0;
}

main().then(code => { process.exitCode = code; }).catch(e => {
  try {
    ensureDirs();
    const line = `[${new Date().toISOString()}] 失败：${e.stack || e.message}\n`;
    fs.appendFileSync(path.join(LOGS, 'error.log'), line, 'utf8');
    console.error('运行失败：' + (e.message || e));
  } catch { console.error(e); }
  process.exitCode = 1;
});
