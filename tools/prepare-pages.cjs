#!/usr/bin/env node
// Actions 用：把当前这期日报作为 GitHub Pages 首页（自动跳到最新一期），没有日报时给一个占位页
const fs = require('node:fs');
const path = require('node:path');
const OUT = path.join(__dirname, '..', 'app', 'out');
fs.mkdirSync(OUT, { recursive: true });

const reports = fs.readdirSync(OUT).filter(f => /galgame日报\.html$/.test(f))
  .map(f => ({ f, m: fs.statSync(path.join(OUT, f)).mtimeMs }))
  .sort((a, b) => b.m - a.m);

let html;
if (reports.length) {
  const target = encodeURIComponent(reports[0].f);
  html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="refresh" content="0; url=./${target}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Galgame 日报</title></head>
<body><p>正在打开最新日报… <a href="./${target}">点这里</a></p></body></html>`;
  console.log('Pages 首页 → ' + reports[0].f);
} else {
  html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Galgame 日报</title></head>
<body style="font-family:sans-serif;padding:24px"><h2>Galgame 日报</h2><p>暂时还没有生成日报。请到仓库的 Actions 页面查看运行日志。</p></body></html>`;
  console.log('本轮没有日报，已写入占位首页');
}
fs.writeFileSync(path.join(OUT, 'index.html'), html, 'utf8');
