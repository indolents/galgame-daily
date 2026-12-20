const fs=require('node:fs');const cheerio=require('cheerio');const p=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));const $=cheerio.load(p.html);
const names=new Set();$('[class]').each((_,el)=>{for(const n of ($(el).attr('class')||'').split(/\s+/))if(/post|reply|floor|pb-|comment|rich|title|article|paging|pager/.test(n))names.add(n);});console.log('Relevant classes:',[...names].join(' '));
for(const selector of ['.pb-content','.pb-main','.post-item','.post-content','.richtext-item','.reply-list','.reply-item','.pb-page','.pb-text-wrapper']){const nodes=$(selector);console.log(selector,nodes.length);if(nodes.length)console.log(nodes.first().toString().slice(0,4500));}
console.log('Short inline scripts:',$('script:not([src])').map((_,el)=>{const v=$(el).html()||'';return v.length<120?v:null;}).get());
console.log('End text:',p.text.slice(-1800));
