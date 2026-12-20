const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function run(main,context){
 const dir=path.join(context.wishlist.root,'checks','pixel-study');await fs.mkdir(dir,{recursive:true});
 const js=code=>main.webContents.executeJavaScript(code,true);
 const ready=async code=>{const until=Date.now()+12000;while(!await js(code)){if(Date.now()>until)throw new Error('像素界面检查超时：'+code);await pause(70);}};
 const click=async selector=>{await ready(`!!document.querySelector(${JSON.stringify(selector)})`);await js(`document.querySelector(${JSON.stringify(selector)}).click()`);};
 const go=async(tool,page)=>{await click(`[data-tool="${tool}"][data-page="${page}"]`);await ready(`document.querySelector('.app-shell').dataset.view===${JSON.stringify(page)}`);};
 const shot=async name=>{await js(`document.querySelector('#notifications').innerHTML='';document.querySelector('.main-scroll').scrollTop=0;new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);await pause(150);await fs.writeFile(path.join(dir,name+'.png'),(await main.webContents.capturePage()).toPNG());};
 await click('.brand');await ready(`!!document.querySelector('.study-hero')`);
 await ready(`document.querySelector('.brand img').complete&&document.querySelector('.brand img').naturalWidth>0`);
 assert.equal(await js(`getComputedStyle(document.documentElement).getPropertyValue('--green').trim()`),'#e8a8cc');
 const background=await js(`getComputedStyle(document.querySelector('.study-hero'),'::before').backgroundImage`);
 assert.match(background,/moonlit-study/);
 assert.equal(await js(`new Promise(resolve=>{const i=new Image();i.onload=()=>resolve(i.naturalWidth>0);i.onerror=()=>resolve(false);i.src=${JSON.stringify(background.slice(5,-2))};})`),true);
 await shot('home-dark');
 await click('[data-action="toggle-appearance"]');await ready(`document.documentElement.dataset.theme==='light'`);await shot('home-light');
 await click('[data-action="toggle-appearance"]');await ready(`document.documentElement.dataset.theme==='dark'`);
 for(const [tool,page] of [['wishlist','galgame-wishes'],['galgame-hub','news'],['galgame-hub','daily-news'],['galgame-hub','calendar'],['galgame-tracker','recommendations'],['tieba','downloads']]){
  await go(tool,page);assert.ok(await js(`document.querySelector('.main-scroll').scrollWidth<=document.querySelector('.main-scroll').clientWidth+1`),page);await shot(page);
 }
 await click('[data-page="settings"]');await ready(`!!document.querySelector('[data-action="toggle-study-art"]')`);
 await click('[data-action="toggle-study-art"]');await ready(`!!document.querySelector('.study-art-muted')`);
 await click('.brand');assert.equal(await js(`getComputedStyle(document.querySelector('.study-hero'),'::before').display`),'none');
 await click('[data-page="settings"]');await click('[data-action="toggle-study-art"]');await ready(`!document.querySelector('.study-art-muted')`);await shot('settings');
 const bounds=main.getBounds();main.setBounds({width:900,height:760});await pause(150);
 for(const [tool,page] of [['wishlist','galgame-wishes'],['galgame-hub','daily-news'],['galgame-hub','calendar']]){
  await go(tool,page);assert.ok(await js(`document.querySelector('.main-scroll').scrollWidth<=document.querySelector('.main-scroll').clientWidth+1`),'窄窗口 '+page);
 }
 await click('.brand');await shot('home-narrow');main.setBounds(bounds);
 return {pixelAssetsLoaded:true,homeNavigation:true,lightAndDark:true,decorationsToggle:true,modulesChecked:6,narrowWindow:true};
}
module.exports={run};
