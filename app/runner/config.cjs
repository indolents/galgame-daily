// 全局配置与路径（手机 Termux / Windows 均可运行）
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = path.resolve(__dirname, '..');            // app/
const RUNTIME = path.join(APP, '.runtime');
const OUT = path.join(APP, 'out');
const LOGS = path.join(APP, 'logs');
const CONFIG_FILE = process.env.GALGAME_CONFIG || path.join(APP, '..', 'config.json');

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1), 'utf8');
  fs.renameSync(tmp, file);
}
function ensureDirs() {
  for (const d of [OUT, LOGS, path.join(RUNTIME, 'schedule'), path.join(RUNTIME, 'schedule-hub', 'inbox'),
    path.join(RUNTIME, 'schedule-hub', 'outbox'), path.join(RUNTIME, 'schedule-hub', 'documents'),
    path.join(RUNTIME, 'schedule-hub', 'results'), path.join(RUNTIME, 'daily'), path.join(OUT, 'covers')]) {
    fs.mkdirSync(d, { recursive: true });
  }
}
function loadDshKey() {
  try {
    const f = path.join(os.homedir(), '.dsh', '.credentials.yaml');
    const t = fs.readFileSync(f, 'utf8');
    const m = t.match(/DEEPSEEK_API_KEY\s*:\s*['"]?([A-Za-z0-9_\-]+)['"]?/);
    return m ? m[1] : '';
  } catch { return ''; }
}
function loadConfig() {
  const cfg = readJSON(CONFIG_FILE, {});
  const key = String(cfg.deepseekKey || process.env.DEEPSEEK_API_KEY || loadDshKey()).trim();
  return {
    deepseekKey: key,
    baseUrl: cfg.baseUrl || 'https://api.deepseek.com',
    model: cfg.model || 'deepseek-chat',
    concurrency: Number(cfg.concurrency) || 3,
    titleBatch: Number(cfg.titleBatch) || 24,
    minIntervalHours: Number(cfg.minIntervalHours) || 44,
    translateChunkChars: Number(cfg.translateChunkChars) || 2200,
    mail: cfg.mail || { enabled: false },
    proxyHint: cfg.proxyHint || '',
  };
}

// 东八区日期工具
const CN_OFFSET = 8 * 3600 * 1000;
function cnDate(ms = Date.now()) {
  const d = new Date(ms + CN_OFFSET);
  return {
    y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(),
    hh: String(d.getUTCHours()).padStart(2, '0'), mm: String(d.getUTCMinutes()).padStart(2, '0'),
    dow: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getUTCDay()],
    iso: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
    dot: `${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`,
    md: `${d.getUTCMonth() + 1}.${String(d.getUTCDate()).padStart(2, '0')}`,
    mdNoPad: `${d.getUTCMonth() + 1}.${d.getUTCDate()}`,
  };
}
function fmtCn(ms) { const c = cnDate(ms); return `${c.m}.${c.d} ${c.hh}:${c.mm}`; }

module.exports = { APP, RUNTIME, OUT, LOGS, CONFIG_FILE, readJSON, writeJSON, ensureDirs, loadConfig, cnDate, fmtCn };
