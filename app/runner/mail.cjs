// 简易日报邮件（纯 Node / nodemailer，无 Electron 图片素材）：统计 + 贴吧列表 + 资讯标题 + 备注
const fs = require('node:fs');
const path = require('node:path');
const { RUNTIME } = require('./config.cjs');

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const br = s => esc(s).replace(/\n/g, '<br>');

function buildHtml({ data, result, iso }) {
  const stats = (data.stats || []).map(s => `<td style="padding:6px 12px;text-align:center;border:1px solid #e5d9cc;background:#fffaf3"><b style="font-size:20px">${esc(s.n)}</b><br><span style="font-size:12px;color:#8a7a6a">${esc(s.label)}</span></td>`).join('');
  const tieba = (data.tieba || []).map((x, i) => `<div style="margin:12px 0;padding:10px 12px;border:1px solid #e5d9cc;border-radius:8px;background:#fffdf9">
    <div style="font-size:12px;color:#b25a7a">${esc(x.tag)}${x.warn ? ' · 注意' : ''}</div>
    <div style="font-weight:bold;margin:4px 0">${i + 1}. ${esc(x.title)}</div>
    <div style="color:#444">${br(x.desc)}</div>
    <div style="color:#555;margin-top:6px;font-size:13px">${br(x.full)}</div>
    <a href="https://tieba.baidu.com/p/${esc(x.id)}" style="font-size:12px;color:#7a6">在贴吧查看原帖</a></div>`).join('');
  const news = (data.news || []).map(n => `<div style="margin:10px 0"><b>${esc(n.title)}</b> <span style="color:#888;font-size:12px">${esc(n.studio || '')} ${esc(n.date || '')} · ${esc((n.tags || []).join(' / '))}</span><div style="color:#555;font-size:13px">${br(n.desc || '')}</div><a href="${esc(n.url || '')}" style="font-size:12px;color:#7a6">原文链接</a></div>`).join('');
  const dlsite = (data.dlsite || []).map(d => `<span style="display:inline-block;margin:2px 6px 2px 0;padding:2px 8px;border:1px solid #e5d9cc;border-radius:10px;font-size:12px">${esc(d.rj)}</span>`).join('');
  return `<div style="max-width:680px;margin:0 auto;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;color:#333;line-height:1.6">
  <h2 style="margin:0 0 2px">Galgame 日报 · ${esc(iso)}</h2>
  <div style="color:#8a7a6a;font-size:13px">覆盖 ${esc(data.span || '')}</div>
  <table style="border-collapse:collapse;margin:14px 0;width:100%"><tr>${stats}</tr></table>
  <h3>贴吧推荐（${(data.tieba || []).length} 条）</h3>${tieba || '<p style="color:#888">本轮无推荐</p>'}
  <h3>Galgame 资讯（${(data.news || []).length} 篇）</h3>${news || '<p style="color:#888">本轮无新作资讯</p>'}
  <h3>DLsite 新品（${(data.dlsite || []).length} 个）</h3>${dlsite || '<p style="color:#888">本轮无新增（或扫描跳过）</p>'}
  <h3>文件</h3>
  <div style="font-size:13px;color:#555">日报：${esc(result.report)}<br>作品介绍：${esc(result.guide)}${result.guideExists ? '' : '（生成失败）'}</div>
  ${data.note ? `<h3>备注</h3><div style="font-size:13px;color:#666">${br(data.note)}</div>` : ''}
  <p style="font-size:12px;color:#999">由手机本地 runner + DeepSeek 自动生成</p></div>`;
}

async function sendDailyMail({ data, result, iso, log = () => {} }) {
  const cfgFile = path.join(RUNTIME, 'mail-config.json');
  if (!fs.existsSync(cfgFile)) { log('[mail] 没有 mail-config.json，跳过发信'); return { ok: false, skipped: true, reason: '无 mail-config.json' }; }
  let nodemailer;
  try { nodemailer = require(path.join(__dirname, '..', 'node_modules', 'nodemailer')); } catch (e) { log('[mail] 找不到 nodemailer，跳过发信'); return { ok: false, skipped: true, reason: '缺 nodemailer' }; }
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  const transport = nodemailer.createTransport({ host: cfg.host, port: Number(cfg.port) || 465, secure: cfg.secure !== false, auth: { user: cfg.user, pass: cfg.pass }, connectionTimeout: 30000, greetingTimeout: 20000 });
  const subject = `galgame 日报 · ${iso}（覆盖 ${data.span}）`;
  try {
    const info = await transport.sendMail({ from: cfg.from || cfg.user, to: cfg.to || cfg.user, subject, html: buildHtml({ data, result, iso }) });
    log(`[mail] 已发送：${subject}（${info.messageId || ''}）`);
    return { ok: true, subject };
  } catch (e) {
    log(`[mail] 发送失败：${e.message}`);
    return { ok: false, error: e.message };
  }
}

module.exports = { sendDailyMail, buildHtml };
