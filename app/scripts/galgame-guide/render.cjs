const fs = require('node:fs');
const path = require('node:path');
const {title} = require('./catalog.cjs');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const number = n => String(n).padStart(2, '0');
const labels = {c:'题材', t:'系统', e:'尺度'};
function workCard(v) {
  const cn = title(v);
  const jp = v.alttitle || v.title;
  const cover = v.image?.url
    ? `<img data-f="cover-src" src="covers/${v.id}.jpg" alt="${esc(cn)}封面" width="150" height="200" loading="lazy"><span hidden>暂无封面</span>`
    : '<span>暂无封面</span>';
  const portraits = v.characters.map(c => `<figure data-character="${c.id}"><button type="button" class="portrait-button" aria-label="查看${esc(c.name)}的立绘"><img src="chars/${c.id}.jpg" alt="" width="150" height="180" loading="lazy"></button><figcaption>${esc(c.name)}</figcaption></figure>`);
  const tags = v.selected.map(t => `<span class="tag ${t.k}" title="${labels[t.k]} · ${esc(t.en)}">${esc(t.label)}</span>`);
  const names = [...new Set([v.title, ...v.titles.map(entry => entry.title)])].join(' ');
  return `<article class="work" data-item="work" data-vn="${v.id}" data-original="${!v.extra}" data-names="${esc(names)}" id="work-${v.id}">
    <div class="cover">${cover}</div>
    <div class="work-body">
      <div class="entry-head">
        <div class="entry-titles">
          <span class="work-origin${v.extra ? ' extra' : ''}">${v.extra ? '系列补充' : '本期收录'}</span>
          <h3 data-f="jp">${esc(jp)}</h3>
          ${cn !== jp ? `<p class="cn" data-f="cn">${esc(cn)}</p>` : ''}
        </div>
        <div class="score"><strong data-f="rating">${v.rating == null ? '暂无评分' : 'VNDB ' + Number(v.rating).toFixed(1)}</strong><span data-f="votes">${v.votecount} 票</span>${v.votecount < 50 ? '<small>票数较少</small>' : ''}</div>
      </div>
      <div class="facts"><span data-f="dev">${esc(v.developers[0]?.name || '会社未知')}</span><span data-f="released">${esc(v.released || '发售日未知')}</span><span data-f="length">${v.length_minutes == null ? '时长未知' : '约 ' + Math.round(v.length_minutes / 60) + ' 小时'}</span><a href="https://vndb.org/${v.id}" target="_blank" rel="noopener noreferrer">VNDB 详情 ↗</a></div>
    </div>
    <div class="tagrow" data-f="tags">${tags.join('') || '<span class="absent">暂无无剧透标签</span>'}</div>
    <div class="cast" data-f="role"><h4>登场女主</h4>${portraits.length ? `<div class="portraits">${portraits.join('')}</div>` : '<p class="absent">VNDB 暂无符合条件的角色图</p>'}</div>
  </article>`;
}

function render({groups, date, issue, originals, total, fallback, reportHref = ''}) {
  const nav = [];
  const sections = groups.map((g, i) => {
    const no = number(i + 1);
    nav.push(`<a class="nav-link" data-item="nav" href="#chapter-${no}"><span data-nav-label>${esc(g.title)}</span><span class="nav-count">${g.works.length} 部</span></a>`);
    const times = g.works.map(v => v.length_minutes).filter(Number.isFinite);
    const hours = times.length ? '平均约 ' + Math.round(times.reduce((a, b) => a + b, 0) / times.length / 60) + ' 小时' : '时长未知';
    const shared = new Map();
    for (const v of g.works) for (const t of v.selected.filter(t => t.k === 'c')) {
      shared.set(t.label, 1 + (shared.get(t.label) || 0));
    }
    const common = [...shared].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => esc(name));
    const issueCount = g.works.filter(v => !v.extra).length;
    const note = `本期收录 ${issueCount} 部 · 系列补充 ${g.works.length - issueCount} 部 · ${hours}`;
    return `<section class="group" data-item="group" id="chapter-${no}">
      <header class="group-head"><h2 data-f="gtitle">${esc(g.title)}</h2><p class="group-meta" data-f="gsub">${note}</p>${common.length ? `<p class="group-meta" data-f="gnote">${common.join(' / ')}</p>` : ''}</header>
      <div class="works" data-slot="works">${g.works.map(workCard).join('\n')}</div></section>`;
  });
  const read = filename => fs.readFileSync(path.join(__dirname, filename), 'utf8');
  const sprite = fs.readFileSync(path.join(__dirname, 'assets', 'chibi-editor.png')).toString('base64');
  const css = read('../galgame-edition.css') + read('base.css').replace('__SPRITE__', 'data:image/png;base64,' + sprite) +
    read('interaction.css') + read('guide.css');
  const fields = {
    STYLE: css,
    ISSUE: esc(issue),
    DATE: esc(date),
    ORIGIN: fallback ? '备用清单收录' : '日报收录',
    ORIGINALS: originals,
    EXTRAS: total - originals,
    REPORTLINK: reportHref ? `<a class="issue-link" href="${esc(encodeURIComponent(reportHref))}"><span aria-hidden="true">←</span> 返回本期日报</a>` : '',
    CONTENTS: nav.length ? `<details class="contents" open><summary>系列与题材目录</summary><nav class="nav-items" aria-label="系列与题材">${nav.join('\n')}</nav><p class="nav-empty" hidden>没有匹配的章节。</p></details>` : '',
    GROUPS: sections.join('\n') || '<p class="empty">本期没有登记作品。</p>',
    SCRIPT: read('interactions.js')
  };
  const index = JSON.stringify({
    date,
    works: groups.flatMap(g => g.works).filter(v => !v.extra).map(v => ({vndb: v.id}))
  }).replace(/</g, '\\u003c');
  return read('shell.html').replace(/__([A-Z0-9]+)__/g, (_, key) => fields[key])
    .replace('</body>', '<script type="application/json" id="work-index">' + index + '</script></body>');
}

module.exports = {render};
