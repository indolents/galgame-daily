const fs=require('node:fs');const cheerio=require('cheerio');const {normalizeURL}=require('../electron/tieba/parse.cjs');
const post=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));const missing=new Set();
for(const floor of post.floors)for(const record of [floor,...floor.replies]){const $=cheerio.load(record.sourceHtml||'',null,false);$('img').each((_,el)=>{const src=normalizeURL($(el).attr('src'));if(src&&!post.assets[src])missing.add(src);});}
console.log([...missing].join('\n'));
