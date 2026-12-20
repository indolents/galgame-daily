const fs = require('node:fs');
const path = require('node:path');
const {readWorks, readCharacters, downloadImages, writeAtomic} = require('./vndb.cjs');
const {buildGroups, selectTags} = require('./catalog.cjs');
const {render} = require('./render.cjs');
const {readIssue, defaultInput} = require('./input.cjs');
const defaultOutput = path.join(process.env.USERPROFILE || process.env.HOME || '.', 'Desktop', 'galgame日报');

async function generate({input = defaultInput, outputDir = defaultOutput, reportFile} = {}) {
  const {date, issue, ids, fallback} = readIssue(path.resolve(input));
  const target = path.resolve(outputDir);
  const works = await readWorks(ids);
  const unknown = new Set();
  const images = new Map();
  let portraits = 0;
  for (const v of works.values()) {
    v.extra = !ids.has(v.id);
    v.selected = selectTags(v.tags, unknown);
    v.characters = await readCharacters(v.id);
    portraits += v.characters.length;
    if (v.image?.url) images.set('covers/' + v.id + '.jpg', v.image.url);
    for (const c of v.characters) images.set('chars/' + c.id + '.jpg', c.url);
  }
  console.log('核对本地图片，共 ' + images.size + ' 张');
  await downloadImages(target, images);
  const groups = buildGroups(works);
  const report = [reportFile, path.join(target, issue + ' galgame日报.html')].find(file =>
    file && path.dirname(path.resolve(file)) === target && fs.existsSync(file));
  const reportHref = report ? path.basename(report) : '';
  const html = render({groups, issue, date, originals: ids.size, total: works.size, fallback, reportHref});
  const file = path.join(target, issue + ' galgame作品介绍.html');
  const logDir = path.join(target, '.guide-tags');
  fs.mkdirSync(logDir, {recursive: true});
  writeAtomic(path.join(logDir, issue + '.log'), [...unknown].sort().join('\n'));
  const allUnknown = new Set();
  for (const entry of fs.readdirSync(logDir).filter(name => /^\d{4}-\d\d-\d\d\.log$/.test(name))) {
    for (const name of fs.readFileSync(path.join(logDir, entry), 'utf8').split('\n').filter(Boolean)) allUnknown.add(name);
  }
  writeAtomic(path.join(target, 'untranslated.log'), [...allUnknown].sort().join('\n'));
  writeAtomic(file, html);
  console.log('已生成 ' + file + '\n' + ids.size + ' 部日报作品 + ' + (works.size - ids.size) + ' 部系列补充，' +
    groups.length + ' 个分组，' + portraits + ' 张角色图，本期待译标签 ' + unknown.size + ' 个。');
  return file;
}

module.exports = {generate, defaultInput, defaultOutput, readIssue};
if (require.main === module) {
  generate({input: process.argv[2], outputDir: process.argv[3]}).catch(error => {
    console.error('作品介绍生成失败：' + error.message);
    process.exitCode = 1;
  });
}
