const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {readIssue} = require('./input.cjs');

function fixture(t, name, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'galgame-input-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}

for (const [date, expected] of [
  ['2026.11.14 周六', '2026-11-14'], ['2027-01-01', '2027-01-01'],
  ['2028/2/29星期二', '2028-02-29']
]) {
  for (const count of [0, 1, 7, 24, 120]) {
    test(date + ' / ' + count + ' works', t => {
      const cards = Array.from({length:count}, (_, i) => ({vndb:'v' + (i + 1)}));
      const file = fixture(t, '日报.json', JSON.stringify({date, cards}));
      const issue = readIssue(file);
      assert.equal(issue.issue, expected);
      assert.equal(issue.ids.size, count);
    });
  }
}

test('modern index takes priority and carries the issue date', t => {
  const file = fixture(t, 'unrelated filename.html', `<title>日报</title>
    <script type="application/json">{"unrelated":true}</script>
    <script data-custom="x" ID='work-index' TYPE='application/json'>
    {"date":"2026-11-14","works":[{"vndb":"v55002"},{"id":"v55002"},{"id":"v10016"}]}</script>
    <script>const W={"v1":{}};</script>`);
  const data = readIssue(file);
  assert.equal(data.issue, '2026-11-14');
  assert.deepEqual([...data.ids], ['v55002', 'v10016']);
  assert.equal(data.fallback, false);
});

for (const declaration of ['var', 'let', 'const']) {
  test('legacy lookup accepts ' + declaration + ' without a following pop variable', t => {
    const json = JSON.stringify({v55002:{t:'含有 } ; " 和 \\ 的标题'}});
    const file = fixture(t, '日报.html', `<title>日报 2027.01.01</title>
      <script>${declaration} W = ${json}; throw new Error('MUST NOT EXECUTE');</script>`);
    assert.deepEqual([...readIssue(file).ids], ['v55002']);
  });
}

test('generic JSON index survives script attribute order and page formatting', t => {
  const file = fixture(t, 'report.htm', `<TITLE>日报 2026/11/14</TITLE>
    <script type=application/json>{"metadata":true}</script>
    <SCRIPT defer type='APPLICATION/JSON'>{"cards":[{"vndb":"v94"}]}</SCRIPT>`);
  assert.equal(readIssue(file).issue, '2026-11-14');
  assert.deepEqual([...readIssue(file).ids], ['v94']);
});

test('invalid dates and IDs fail before any output is generated', t => {
  for (const data of [
    {date:'2027-02-29',cards:[]}, {date:'2026-13-01',cards:[]},
    {date:'2026-11-14',cards:[{vndb:'v0'}]},
    {date:'2026-11-14',cards:[{vndb:'../../x'}]},
    {date:'2026-11-14'}, {cards:[]}
  ]) {
    const file = fixture(t, 'invalid.json', JSON.stringify(data));
    assert.throws(() => readIssue(file));
  }
});

test('a missing dragged file cannot silently use a different works-meta file', t => {
  const file = fixture(t, 'works-meta.json', '{"date":"2026-11-14","works":[{"id":"v94"}]}');
  assert.throws(() => readIssue(path.join(path.dirname(file), 'missing.html')), /找不到输入日报/);
});

test('a broken explicit index cannot silently switch to the old lookup', t => {
  const file = fixture(t, '日报.html', `<title>日报 2026-11-14</title>
    <script type="application/json" id="work-index">broken</script>
    <script>var W={"v94":{}};</script>`);
  assert.throws(() => readIssue(file));
});
