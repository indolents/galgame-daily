const fs=require('node:fs');const source=fs.readFileSync(process.argv[2],'utf8');
for(const value of process.argv.slice(3)){let at=0,count=0;while((at=source.indexOf(value,at))>=0&&count<4){console.log('\nKEY '+value+'\n'+source.slice(Math.max(0,at-900),at+1800));at+=value.length;count++;}}
