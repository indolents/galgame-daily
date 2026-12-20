// DeepSeek API 客户端（OpenAI 兼容 chat/completions）+ 简易重试与用量记账
const fs = require('node:fs');
const path = require('node:path');
const { LOGS, ensureDirs } = require('./config.cjs');

const sleep = ms => new Promise(r => setTimeout(r, ms));

function stripFence(text) {
  let t = String(text == null ? '' : text).trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  return t;
}
function parseJsonLoose(text) {
  const t = stripFence(text);
  try { return JSON.parse(t); } catch (e) { /* 尝试截取最外层对象/数组 */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { /* next */ } }
  const c = t.indexOf('['), d = t.lastIndexOf(']');
  if (c >= 0 && d > c) { try { return JSON.parse(t.slice(c, d + 1)); } catch (e) { /* next */ } }
  throw new Error('模型返回不是有效 JSON：' + t.slice(0, 160).replace(/\s+/g, ' '));
}

class DeepSeek {
  constructor(cfg) {
    this.cfg = cfg;
    this.usage = { calls: 0, prompt: 0, completion: 0, cached: 0 };
    if (!cfg.deepseekKey) throw new Error('未找到 DeepSeek API Key：请在 config.json 的 deepseekKey 填写，或设置环境变量 DEEPSEEK_API_KEY');
  }
  log(line) {
    try {
      ensureDirs();
      fs.appendFileSync(path.join(LOGS, 'llm.log'), `[${new Date().toISOString()}] ${line}\n`, 'utf8');
    } catch { /* ignore */ }
  }
  async raw(messages, { json = false, maxTokens = 4096, temperature = 0.2, timeoutMs = 180000, label = '', retries = 3 } = {}) {
    const body = {
      model: this.cfg.model,
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: false,
    };
    if (json) body.response_format = { type: 'json_object' };
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const t0 = Date.now();
      try {
        const r = await fetch(this.cfg.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
          method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.cfg.deepseekKey },
          body: JSON.stringify(body),
        });
        const text = await r.text();
        let j = null; try { j = JSON.parse(text); } catch { /* non-json */ }
        if (!r.ok) {
          const msg = j?.error?.message || text.slice(0, 240);
          if (r.status === 402) throw Object.assign(new Error('DeepSeek 余额不足（HTTP 402）：' + msg), { fatal: true });
          if (r.status === 401 || r.status === 403) throw Object.assign(new Error('DeepSeek API Key 无效或无权限（HTTP ' + r.status + '）：' + msg), { fatal: true });
          const retryable = r.status === 429 || r.status >= 500 || r.status === 408;
          const e = new Error(`DeepSeek HTTP ${r.status}：${msg}`);
          e.retryable = retryable;
          throw e;
        }
        const msg = j?.choices?.[0]?.message?.content;
        if (typeof msg !== 'string' || !msg.trim()) throw Object.assign(new Error('DeepSeek 返回空内容'), { retryable: true });
        const u = j.usage || {};
        this.usage.calls++;
        this.usage.prompt += u.prompt_tokens || 0;
        this.usage.completion += u.completion_tokens || 0;
        this.usage.cached += u.prompt_cache_hit_tokens || 0;
        this.log(`${label || 'chat'} ok ${Date.now() - t0}ms in=${u.prompt_tokens || 0}(hit ${u.prompt_cache_hit_tokens || 0}) out=${u.completion_tokens || 0} finish=${j.choices?.[0]?.finish_reason}`);
        if (j.choices?.[0]?.finish_reason === 'length') {
          const e = new Error('DeepSeek 输出达到 max_tokens 上限被截断'); e.truncated = true; e.partial = msg; throw e;
        }
        return msg;
      } catch (e) {
        lastErr = e;
        if (e.fatal) throw e;
        if (e.truncated) throw e;
        const retryable = e.retryable !== false;
        this.log(`${label || 'chat'} fail attempt ${attempt + 1}/${retries + 1}: ${e.name === 'AbortError' ? 'timeout' : e.message}`);
        if (!retryable || attempt === retries) break;
        await sleep([2000, 5000, 10000, 15000][attempt] || 15000);
      } finally { clearTimeout(timer); }
    }
    throw lastErr;
  }
  // 要求返回 JSON 对象；解析失败自动重试一次
  async json({ system, user, maxTokens = 4096, temperature = 0.1, label = '' }) {
    const messages = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: user });
    for (let i = 0; i < 2; i++) {
      const raw = await this.raw(messages, { json: true, maxTokens, temperature, label });
      try { return parseJsonLoose(raw); } catch (e) {
        if (i === 1) throw e;
        this.log((label || 'json') + ' parse fail, retry: ' + e.message.slice(0, 120));
        messages.push({ role: 'assistant', content: raw });
        messages.push({ role: 'user', content: '上一条不是合法 JSON。请只输出合法 JSON，不要 Markdown 代码块、不要解释。' });
      }
    }
  }
  summary() {
    const u = this.usage;
    return `DeepSeek 调用 ${u.calls} 次，输入 ${u.prompt} tokens（缓存命中 ${u.cached}），输出 ${u.completion} tokens`;
  }
}

module.exports = { DeepSeek, parseJsonLoose, stripFence, sleep };
