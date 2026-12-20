// Build the small offline name dictionary bundled with Electron; definitions stay in data/.
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=path.join(root,'data/vndb-tags/2026-11-06/tags.zh-CN.draft.json');
const draft=JSON.parse(fs.readFileSync(source,'utf8'));
const names={};
for(const [id,tag] of Object.entries(draft.entries)){
 if(!/^g\d+$/.test(id)||typeof tag.name_zh!=='string'||!tag.name_zh.trim())throw new Error('Missing translated tag: '+id);
 names[id]=tag.name_zh.trim();
}
fs.writeFileSync(path.join(root,'electron/wishlist/vndb-tags.zh-CN.json'),JSON.stringify(names,null,2)+'\n');
console.log('Bundled '+Object.keys(names).length+' Chinese tag names');
