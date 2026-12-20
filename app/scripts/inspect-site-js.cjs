const fs=require('node:fs');const source=fs.readFileSync(process.argv[2],'utf8');
const strings=[...source.matchAll(/["']([^"'\n]{1,180})["']/g)].map(m=>m[1]);
console.log([...new Set(strings.filter(s=>s.includes('/')&&/pb|post|comment|reply|thread|storethread/.test(s)))].slice(0,100).join('\n'));
for(const name of ['getPost','postList','post_list','comment_list','replyList','threadDetail','getThread','/mg/','/p/','pb-page']){const index=source.indexOf(name);if(index>=0)console.log('\nMATCH '+name+'\n'+source.slice(Math.max(0,index-250),index+600));}
