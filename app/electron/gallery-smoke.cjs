const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {nativeImage}=require('electron');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(main,context){
 const {wishlist:w,galgameHub:hub,store}=context,checks=path.join(w.root,'checks');
 const shapes=[{id:'landscape',width:640,height:400,label:'横向封面'},{id:'portrait',width:240,height:400,label:'竖向封面'},{id:'square',width:400,height:400,label:'方形封面'}];
 for(const shape of shapes){
  const pixels=Buffer.alloc(shape.width*shape.height*4);for(let y=0;y<shape.height;y++)for(let x=0;x<shape.width;x++){const i=(y*shape.width+x)*4;pixels[i]=100+Math.round(65*x/shape.width);pixels[i+1]=130+Math.round(55*y/shape.height);pixels[i+2]=130+Math.round(55*x/shape.width);pixels[i+3]=255;}
  shape.file=String(shapes.indexOf(shape)+4).repeat(32)+'.jpg';await fs.writeFile(path.join(w.root,'media',shape.file),nativeImage.createFromBitmap(pixels,{width:shape.width,height:shape.height}).toJPEG(85));shape.cover='wcover://local/'+shape.file;
 }
 const rows=[...shapes,{id:'missing',label:'暂无封面'}].map((shape,i)=>({id:'gallery-'+shape.id,title:'离线样例 · '+shape.label,tags:['视觉小说','恋爱','奇幻','多结局'],cover:shape.cover,releaseDate:'2027-01-01',note:'封面完整显示，保留每张图片的原始比例。',source:{kind:'manual',id:'',title:'离线展示样例',url:'https://vndb.org/v1'},createdAt:Date.now()+i}));
 w.data.items=Object.fromEntries(rows.map(r=>[r.id,r]));await w.save();w.changed();
 const js=code=>main.webContents.executeJavaScript(code,true);
 const ready=async code=>{const end=Date.now()+15000;while(!await js(code)){if(Date.now()>end)throw new Error('画廊检查等待超时：'+code);await pause(60);}};
 const click=selector=>js(`document.querySelector(${JSON.stringify(selector)}).click()`);
 const go=async(tool,page)=>{await click(`[data-tool="${tool}"][data-page="${page}"]`);await ready(`!!document.querySelector('[data-tool="${tool}"][data-page="${page}"][aria-current="page"]')`);};
 const paint=async()=>{await js(`document.querySelector('#notifications').innerHTML='';new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);await pause(130);};
 const frames=async(selector,expected)=>{
  await ready(`document.querySelectorAll(${JSON.stringify(selector)}).length===${expected}`);
  await ready(`[...document.querySelectorAll('.gallery-cover-img')].every(i=>i.complete&&i.naturalWidth>0)`);
  const values=await js(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(frame=>{const box=frame.getBoundingClientRect(),img=frame.querySelector('.gallery-cover-img');return {ratio:box.width/box.height,fit:img&&getComputedStyle(img).objectFit,blur:frame.querySelector('.gallery-cover-blur')&&getComputedStyle(frame.querySelector('.gallery-cover-blur')).filter};})`);
  for(const frame of values){assert.ok(Math.abs(frame.ratio-1.6)<.015,JSON.stringify(frame));if(frame.fit){assert.equal(frame.fit,'contain');assert.match(frame.blur,/blur/);}}
 };
 await go('wishlist','galgame-wishes');await click('[data-action="module:section"][data-section="wishlist"]');await frames('.wish-grid .gallery-cover',4);
 await click('[data-wish-id="gallery-portrait"] [data-action="gallery-image"]');await ready(`!!document.querySelector('dialog.image-modal[open] img')`);assert.ok(await js(`document.querySelector('dialog.image-modal img').src.endsWith(${JSON.stringify(shapes[1].file)})`));await click('dialog.image-modal [data-action="close-dialog"]');
 await click('[data-wish-id="gallery-square"] .gallery-menu>summary');await ready(`!!document.querySelector('[data-wish-id="gallery-square"] .gallery-menu[open]')`);await click('.wish-page h2');assert.equal(await js(`!!document.querySelector('.gallery-menu[open]')`),false);
 await click('[data-wish-id="gallery-square"] [data-action="module:details"]');await ready(`document.querySelector('[data-wish-id="gallery-square"] .gallery-details').hidden===false`);
 store.state.settings.appearance='light';context.emit();await ready(`document.documentElement.dataset.theme==='light'`);await paint();await fs.writeFile(path.join(checks,'gallery-wishes-light.png'),(await main.webContents.capturePage()).toPNG());
 store.state.settings.appearance='dark';context.emit();await ready(`document.documentElement.dataset.theme==='dark'`);await paint();await fs.writeFile(path.join(checks,'gallery-wishes-dark.png'),(await main.webContents.capturePage()).toPNG());
 const records=rows.map((r,i)=>({...r,id:'RJ'+(990000+i),source:'dlsite',url:'https://www.dlsite.com/maniax/work/=/product_id/RJ'+(990000+i)+'.html',studio:'离线测试工作室',original:'原文简介保留在展开的详情中。',analysis:{summary:'离线展示资料：在小镇探索角色之间的故事。',appeal:'探索与剧情结合。',novelty:'多种不同的叙事视角。'},analysisStatus:'done',gameType:'ADV',ranks:{},firstSeenAt:Date.now(),lastSeenAt:Date.now()}));
 hub.data.records=Object.fromEntries(records.map(r=>[r.id,r]));hub.changed();await go('galgame-hub','games');await frames('.hub-grid .gallery-cover',4);
 await click('.hub-grid [data-action="module:expand"]');await ready(`document.querySelector('.hub-grid .gallery-details').hidden===false`);assert.ok(await js(`document.querySelector('.hub-grid .gallery-details .hub-original').checkVisibility()`));
 await paint();await fs.writeFile(path.join(checks,'gallery-dlsite-dark.png'),(await main.webContents.capturePage()).toPNG());
 hub.data.records=Object.fromEntries(records.map(r=>[r.id,{...r,source:'bugbug',url:'https://www.bugbug.news/b_game/12345/',events:[],newsFilter:{status:'included',reason:'离线界面样例',since:''}}]));hub.changed();await go('galgame-hub','news');await frames('.hub-grid .gallery-cover',4);await paint();await fs.writeFile(path.join(checks,'gallery-news-dark.png'),(await main.webContents.capturePage()).toPNG());
 const bounds=main.getBounds();main.setBounds({width:900,height:800});await pause(150);assert.ok(await js(`document.querySelector('.main-scroll').scrollWidth<=document.querySelector('.main-scroll').clientWidth+1`));await frames('.hub-grid .gallery-cover',4);main.setBounds(bounds);
 return {fixedCoverRatio:true,portraitLandscapeSquare:true,uncroppedImages:true,coverLightbox:true,galleryMenu:true,details:true,lightAndDark:true,narrowViewport:true};
}
module.exports={run};
