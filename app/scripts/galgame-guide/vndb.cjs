const fs = require('node:fs');
const path = require('node:path');

const cacheDir = path.resolve(__dirname, '../../.runtime/galgame-guide-cache-v1');
const relationTypes = new Set(['seq', 'preq', 'fan', 'side', 'set', 'ser', 'par', 'orig']);
const vnFields = 'title,alttitle,titles{lang,title},rating,votecount,released,length_minutes,developers.name,tags{id,name,rating,spoiler,category},image.url,relations{id,relation}';
const charFields = 'name,original,sex,image.url,vns{id,role}';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let lastRequest = 0;

function writeAtomic(file, bytes) {
  const tmp = file + '.' + process.pid + '.' + Math.random().toString(36).slice(2) + '.tmp';
  try {
    fs.writeFileSync(tmp, bytes, {flag: 'wx'});
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, {force: true});
  }
}

async function cached(kind, id, fetchValue) {
  fs.mkdirSync(cacheDir, {recursive: true});
  const file = path.join(cacheDir, kind + '-' + id + '.json');
  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 86400000) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  const value = await fetchValue();
  writeAtomic(file, JSON.stringify(value));
  return value;
}

async function query(endpoint, body) {
  for (let attempt = 0; ; attempt++) {
    await sleep(Math.max(0, 350 - (Date.now() - lastRequest)));
    lastRequest = Date.now();
    const res = await fetch('https://api.vndb.org/kana/' + endpoint, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body), signal: AbortSignal.timeout(45000)
    }).catch(error => {
      if (attempt >= 2) throw error;
      return null;
    });
    if (res?.ok) return res.json();
    const retryable = !res || res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 4) {
      throw new Error('VNDB ' + endpoint + ' ' + res?.status + ' ' + (res ? await res.text() : '网络连接失败'));
    }
    const delay = res?.status === 429 ? Math.max(60, Number(res.headers.get('retry-after')) || 0) : 2 ** attempt;
    console.warn('VNDB 请求稍后重试，等待 ' + delay + ' 秒');
    await sleep(delay * 1000);
  }
}

async function readWorks(originals) {
  let frontier = [...originals];
  const seen = new Set(frontier);
  const works = new Map();
  for (let depth = 0; depth <= 2 && frontier.length; depth++) {
    console.log('读取 VNDB，第 ' + depth + ' 层共 ' + frontier.length + ' 部');
    const next = [];
    for (const id of frontier) {
      const vn = await cached('vn', id, async () => {
        const result = await query('vn', {filters: ['id', '=', id], fields: vnFields, results: 1});
        if (result.results[0]?.id !== id) throw new Error('VNDB 未找到作品 ' + id);
        return result.results[0];
      });
      works.set(id, vn);
      if (depth === 2) continue;
      for (const rel of vn.relations) {
        if (!relationTypes.has(rel.relation) || seen.has(rel.id)) continue;
        seen.add(rel.id);
        next.push(rel.id);
      }
    }
    frontier = next;
  }
  return works;
}

async function readCharacters(id) {
  return cached('chars', id, async () => {
    const characters = [];
    for (let page = 1; ; page++) {
      const data = await query('character', {
        filters: ['vn', '=', ['id', '=', id]], fields: charFields, sort: 'id', results: 60, page
      });
      for (const c of data.results) {
        const lead = c.vns.some(v => v.id === id && ['main', 'primary'].includes(v.role));
        if (lead && c.sex?.[0] === 'f' && c.image?.url) {
          characters.push({id: c.id, name: c.original || c.name, url: c.image.url});
        }
      }
      if (!data.more) return characters;
    }
  });
}

function isImage(data) {
  return (data[0] === 255 && data[1] === 216 && data[2] === 255 && data.lastIndexOf(Buffer.from([255, 217])) > 3)
    || (data.readUInt32BE(0) === 0x89504e47 && data.includes(Buffer.from('IEND')))
    || (data.toString('ascii', 8, 12) === 'WEBP' && data.readUInt32LE(4) + 8 === data.length);
}

async function downloadImages(target, jobs) {
  for (const dir of ['covers', 'chars']) fs.mkdirSync(path.join(target, dir), {recursive: true});
  const pending = [...jobs];
  async function worker() {
    while (pending.length) {
      const [relative, rawUrl] = pending.pop();
      const file = path.join(target, relative);
      if (fs.existsSync(file)) {
        const bytes = fs.readFileSync(file);
        if (bytes.length > 12 && isImage(bytes)) continue;
      }
      const url = new URL(rawUrl, 'https://t.vndb.org');
      if (url.origin !== 'https://t.vndb.org') throw new Error('VNDB 图片地址异常 ' + url.origin);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch(url, {signal: AbortSignal.timeout(35000)});
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const bytes = Buffer.from(await res.arrayBuffer());
          if (bytes.length < 12 || !isImage(bytes)) throw new Error('图片数据不完整');
          writeAtomic(file, bytes);
          break;
        } catch (error) {
          if (attempt) throw new Error(relative + ' 下载失败：' + error.message);
          await sleep(1000);
        }
      }
    }
  }
  const results = await Promise.allSettled(Array.from({length: 3}, worker));
  for (const r of results) if (r.status === 'rejected') throw r.reason;
}

module.exports = {readWorks, readCharacters, downloadImages, writeAtomic, relationTypes};
