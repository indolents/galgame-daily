const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {nativeImage}=require('electron');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(main,hub){
 const checks=path.join(hub.root,'checks'),js=code=>main.webContents.executeJavaScript(code,true);
 const ready=async code=>{const end=Date.now()+15000;while(!await js(code)){if(Date.now()>end)throw new Error('新旧标签界面等待超时：'+code);await sleep(70);}};
 const click=selector=>js(`document.querySelector(${JSON.stringify(selector)}).click()`);
 const paint=async()=>{await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await sleep(180);};
 const base=hub.data.records.RJ12345;base.discoveryOrder=1;
 hub.data.records.RJ54321={...structuredClone(base),id:'RJ54321',title:'离线样例 · 本轮新作',discoveryOrder:2,discoveryScanId:'fixture-current',favorite:false};
 hub.data.records.RJ99999={...structuredClone(base),id:'RJ99999',title:'离线样例 · 曾经上榜',discoveryOrder:3,favorite:false};
 hub.data.dlsiteDiscovery={sequence:3,current:{id:'fixture-current',startedAt:Date.now(),completedAt:Date.now()},pending:null};hub.changed();
 await click('[data-tool="galgame-hub"][data-page="games"]');await click('[data-action="module:period"][data-period="all"]');await ready(`document.querySelectorAll('[data-discovery]').length===3`);
 await click('[data-action="module:period"][data-period="fresh"]');await ready(`document.querySelectorAll('.hub-card').length===1&&!!document.querySelector('[data-hub-id="RJ54321"]')`);assert.ok(await js(`document.querySelector('[data-discovery="new"]').textContent.includes('初见 #002')`));
 await click('[data-action="module:period"][data-period="seen"]');await ready(`document.querySelectorAll('.hub-card').length===2`);assert.deepEqual(await js(`[...document.querySelectorAll('.hub-card')].map(r=>r.dataset.hubId)`),['RJ12345','RJ99999']);
 await click('[data-action="module:period"][data-period="all"]');await ready(`document.querySelectorAll('.discovery-emblem img').length===3&&[...document.querySelectorAll('.discovery-emblem img')].every(i=>i.complete&&i.naturalWidth>0)`);
 const assetDir=path.join(__dirname,'../../dist/assets');for(const name of (await fs.readdir(assetDir)).filter(n=>/^(succubus-new|angel-old).*\.png$/.test(n))){const img=nativeImage.createFromBuffer(await fs.readFile(path.join(assetDir,name)));assert.ok(!img.isEmpty());const pixels=img.toBitmap();let transparent=false,opaque=false;for(let i=3;i<pixels.length;i+=4){transparent||=pixels[i]===0;opaque||=pixels[i]===255;if(transparent&&opaque)break;}assert.ok(transparent&&opaque,'透明背景必须保留真实 alpha：'+name);}
 for(const appearance of ['light','dark']){if(await js(`document.documentElement.dataset.theme`)!==appearance)await click('[data-action="toggle-appearance"]');await ready(`document.documentElement.dataset.theme==='${appearance}'`);await js(`document.querySelector('#notifications').innerHTML=''`);await paint();await fs.writeFile(path.join(checks,'discovery-'+appearance+'.png'),(await main.webContents.capturePage()).toPNG());}
 hub.data.dlsiteDiscovery.current={id:'next-complete',startedAt:Date.now(),completedAt:Date.now()};hub.changed();await click('[data-action="module:period"][data-period="fresh"]');await ready(`document.querySelector('.hub-empty')?.textContent.includes('本轮没有首次发现')`);assert.equal(await js(`document.querySelectorAll('.hub-card').length`),0);
 await click('[data-action="module:period"][data-period="seen"]');await ready(`document.querySelectorAll('[data-discovery="old"]').length===3`);
 return {newOldTabs:true,stableFirstSeenOrder:true,newToOldRotation:true,emptyNewState:true,generatedBadgesLoaded:true,trueAlpha:true,lightAndDark:true};
}
module.exports={run};
