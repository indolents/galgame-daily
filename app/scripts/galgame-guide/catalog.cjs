const seed = require('./tags.json');
const localNames = require('../../electron/wishlist/vndb-tags.zh-CN.json');
const {relationTypes} = require('./vndb.cjs');

const excluded = [
  /^(Male Protagonist|Protagonist with a Face|ADV|Sounds of Copulation|Sex with Protagonist Only|Cunnilingus|Handjob|Sixty-nine|Pissing|Humping|Shrug|Watashi|Pantyhose|Mary Jane|Miniskirt|Blouse|Corset|Gloves|Coat|Tracksuit|Pajamas|Defloration|Only a Single Heroine|Only Virgin Heroines|Protagonist with Voice Acting|Student Heroine|High School Student Heroine|Heroine with Big Breasts|Modern Day Japan)$/,
  /(Position|Masturbation|Insertion|Hairjob|Socks|Uniform)$/, /Blowjob|Boobjob|Footjob/,
  /^(Vaginal |Anal |Missionary|Cowgirl|Doggy|Sitting Sex|Standing Sex|Quickie|Twin Tail|Ribbon|Japanese |School |Student Club |Protagonist's )/,
  /^(Sex on Toilet|Sex in Public Places|Sex at School|Bathroom Sex|Outdoor Sex|Church Sex)$/,
  /^(Late|Early|High|Low) Sexual Content$/
];
const category = {cont: 'c', tech: 't', ero: 'e'};
const classes = [
  ['恐怖 · 悬疑', ['Horror', 'Mystery', 'Confinement']],
  ['拔作 · 特殊题材', ['Netorare', 'Netori', 'BDSM', 'Nukige']],
  ['恋爱 · 日常', ['Romance', 'Slice of Life', 'Comedy']],
  ['剧情 · 关系', ['Drama', 'Dramatic Love Triangle', 'Relationship Problems']]
];

function selectTags(tags, unknown) {
  const eligible = tags.filter(t => t.spoiler === 0 && category[t.category] && !excluded.some(re => re.test(t.name)))
    .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name, 'en'));
  const translated = eligible.map(t => ({
    en: t.name, label: seed[t.name]?.cn || localNames[t.id] || t.name,
    k: seed[t.name]?.k || category[t.category], known: !!(seed[t.name] || localNames[t.id])
  }));
  const chosen = [];
  const seen = new Set();
  function add(t) {
    if (seen.has(t.label)) return;
    seen.add(t.label);
    chosen.push(t);
    if (!t.known) unknown.add(t.en);
  }
  for (const [k, limit] of [['c', 8], ['t', 4], ['e', 4]]) {
    const start = chosen.length;
    for (const t of translated) {
      if (chosen.length - start === limit) break;
      if (t.k === k) add(t);
    }
  }
  for (const t of translated) {
    if (chosen.length >= 12) break;
    add(t);
  }
  return chosen;
}

function title(v) {
  return v.titles.find(t => t.lang === 'zh-Hans')?.title ||
    v.titles.find(t => t.lang.startsWith('zh'))?.title || v.alttitle || v.title;
}

function theme(v) {
  const names = new Set(v.tags.filter(t => t.spoiler === 0).map(t => t.name));
  return classes.find(([, terms]) => terms.some(t => names.has(t)))?.[0] || '其他作品';
}

function buildGroups(works) {
  const edges = new Map([...works.keys()].map(id => [id, new Set()]));
  for (const v of works.values()) {
    for (const rel of v.relations) {
      if (!relationTypes.has(rel.relation) || !works.has(rel.id)) continue;
      edges.get(v.id).add(rel.id);
      edges.get(rel.id).add(v.id);
    }
  }
  const groups = [];
  const singles = new Map();
  const visited = new Set();
  for (const id of works.keys()) {
    if (visited.has(id)) continue;
    const component = new Set([id]);
    for (const member of component) {
      visited.add(member);
      for (const next of edges.get(member)) component.add(next);
    }
    const entries = [...component].map(member => works.get(member));
    if (entries.length > 1) {
      entries.sort((a, b) => (a.released || 'zz').localeCompare(b.released || 'zz') || a.id.localeCompare(b.id, 'en', {numeric:true}));
      const base = title(entries[0]).replace(/[～~〜].*$/u, '').trim() || title(entries[0]);
      groups.push({title: base + ' 系列', works: entries});
    } else {
      const name = theme(entries[0]);
      if (!singles.has(name)) singles.set(name, {title: name, works: []});
      singles.get(name).works.push(entries[0]);
    }
  }
  return [...groups, ...singles.values()].sort((a, b) => b.works.length - a.works.length);
}

module.exports = {selectTags, buildGroups, title};
