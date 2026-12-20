const fs = require('node:fs');
const path = require('node:path');

const defaultInput = path.resolve(__dirname, '../../.runtime/daily-data.json');

function attribute(attributes, name) {
  const match = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(attributes);
  return match ? match[1] ?? match[2] ?? match[3] : '';
}

function jsonObjectAtStart(text) {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(text.slice(0, i + 1));
  }
  throw new Error('日报 HTML 中的旧版作品索引不完整');
}

function readHtmlIssue(html) {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '';
  const titleDate = /\b(\d{4}[.\/-]\d{1,2}[.\/-]\d{1,2})\b/.exec(title)?.[1];
  // Prefer the explicit machine-readable index over presentation JavaScript.
  const primary = scripts.find(s => attribute(s[1], 'id') === 'work-index');
  if (primary) {
    const data = JSON.parse(primary[2]);
    return {...data, date: data.date || titleDate};
  }
  for (const [, attributes, body] of scripts) {
    if (attribute(attributes, 'type').toLowerCase() !== 'application/json') continue;
    let data;
    try { data = JSON.parse(body); } catch { continue; }
    if (data && (Array.isArray(data.works) || Array.isArray(data.cards))) {
      return {...data, date: data.date || titleDate};
    }
  }
  for (const [, attributes, body] of scripts) {
    if (attribute(attributes, 'type').toLowerCase() === 'application/json') continue;
    const lookup = /\b(?:var|let|const)\s+W\s*=\s*(\{)/.exec(body);
    if (lookup) {
      const data = jsonObjectAtStart(body.slice(lookup.index + lookup[0].length - 1));
      return {date: titleDate, cards: Object.keys(data).map(vndb => ({vndb}))};
    }
  }
  throw new Error('日报 HTML 缺少作品索引，请使用包含 date 和 cards 的日报 JSON');
}

function normalizeDate(value) {
  const date = String(value || '').trim();
  const match = /^(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})(?:$|\s|周|星期)/.exec(date);
  if (!match) throw new Error('日报日期格式无效：' + date);
  const issue = [match[1], match[2].padStart(2, '0'), match[3].padStart(2, '0')].join('-');
  const parsed = new Date(issue + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== issue) {
    throw new Error('日报日期无效：' + date);
  }
  return {date, issue};
}

function readIssue(input = defaultInput) {
  let file = path.resolve(input);
  let fallback = false;
  if (!fs.existsSync(file)) {
    if (file !== defaultInput) throw new Error('找不到输入日报：' + file);
    file = path.join(path.dirname(file), 'works-meta.json');
    if (!fs.existsSync(file)) throw new Error('找不到日报或同目录备用作品清单：' + input);
    fallback = true;
  }
  const content = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const html = /\.html?$/i.test(file);
  const data = html ? readHtmlIssue(content) : JSON.parse(content);
  const records = data?.cards ?? data?.works;
  if (!Array.isArray(records)) throw new Error('日报缺少作品数组 ' + file);
  const ids = new Set();
  for (const [index, row] of records.entries()) {
    const id = String(row?.vndb ?? row?.id ?? '').trim();
    if (!/^v[1-9]\d*$/.test(id)) throw new Error('第 ' + (index + 1) + ' 条作品编号无效：' + id);
    ids.add(id);
  }
  // Old works-meta files have no issue date. Keep their historical fallback.
  fallback ||= !html && !('cards' in data) && Array.isArray(data.works);
  const modified = fs.statSync(file).mtime;
  const fileDate = [modified.getFullYear(), modified.getMonth() + 1, modified.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  return {...normalizeDate(data.date || (fallback ? fileDate : '')), ids, fallback};
}

module.exports = {readIssue, defaultInput};
