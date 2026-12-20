const fs=require('node:fs/promises');const path=require('node:path');const {spawn}=require('node:child_process');const assert=require('node:assert/strict');
const {defaults,writeJSON}=require('../electron/store.cjs');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
  const root=path.resolve(__dirname,'..'),profile=path.join(root,'.runtime','offline-verify-'+Date.now()),source=process.argv[2];
  const post=JSON.parse(await fs.readFile(path.join(source,'post.json'),'utf8'));await fs.mkdir(path.join(profile,'posts',post.id),{recursive:true});await fs.cp(source,path.join(profile,'posts',post.id),{recursive:true});
  const {floors,...summary}=post;const now=new Date().toISOString();const jobs=Array.from({length:32},(_,i)=>({id:'scroll-check-'+i,tool:'tieba',postId:String(9000000000+i),forum:i<8?'游戏':i<16?'动漫':i<24?'':post.forum,title:'滚动检查任务'+(i+1),status:['completed','paused','failed','partial'][i%4],phase:'检查样本',progress:100,page:3,pages:3,createdAt:now,updatedAt:now}));await writeJSON(path.join(profile,'index.json'),{settings:{...defaults,appearance:'light'},posts:[summary],favorites:[{id:'8888888801',title:'春季插画分享',forum:'动漫',url:'https://tieba.baidu.com/p/8888888801'},{id:'8888888802',title:'待存档攻略',forum:'游戏',url:'https://tieba.baidu.com/p/8888888802'},{id:'8888888803',title:'未知吧名链接',forum:'',url:'https://tieba.baidu.com/p/8888888803'}],jobs,customScenes:[]});
  const development=process.argv.includes('--dev');
  const child=spawn(development?path.join(root,'node_modules/electron/dist/electron.exe'):path.join(root,'release/win-unpacked/MonsterToolbox.exe'),[...(development?[root]:[]),'--data-dir='+profile,'--remote-debugging-port=9337','--remote-debugging-address=127.0.0.1','--probe-post=none'],{windowsHide:true,stdio:'ignore'});
  let socket;try{
    let target;const until=Date.now()+20000;while(!target){if(Date.now()>until)throw new Error('检查窗口启动超时');try{target=(await (await fetch('http://127.0.0.1:9337/json/list')).json()).find(t=>t.type==='page'&&t.url.startsWith('file:'));}catch{}if(!target)await pause(100);}
    socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
    let sequence=0;const requests=new Map();const network=[];socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const request=requests.get(message.id);if(request){requests.delete(message.id);message.error?request.reject(new Error(message.error.message)):request.resolve(message.result);}}if(message.method==='Network.requestWillBeSent'&&/^https?:/.test(message.params.request.url))network.push(new URL(message.params.request.url).hostname);});
    const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{requests.delete(id);reject(new Error('CDP timeout: '+method));},12000);requests.set(id,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});socket.send(JSON.stringify({id,method,params}));});
    const evaluate=async expression=>{const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text);return result.result.value;};
    async function ready(expression){const deadline=Date.now()+20000;while(!await evaluate(expression)){if(Date.now()>deadline)throw new Error('离线界面等待超时：'+expression);await pause(60);}}
    console.log('check: debugger connected');await send('Network.enable');await ready(`document.querySelector('.post-main[data-id="${post.id}"]')!==null`);console.log('check: library card present');await evaluate(`document.querySelector('.post-main[data-id="${post.id}"]').click()`);await ready(`document.querySelectorAll('.reader-floor').length===${post.floors.length}`);console.log('check: reader floors rendered');
    await evaluate(`document.querySelectorAll('.reader-floor img').forEach(i=>i.loading='eager')`);await ready(`[...document.querySelectorAll('.reader-floor img')].every(i=>i.complete)`);
    const images=await evaluate(`[...document.querySelectorAll('.reader-floor img')].map(i=>({local:i.src.startsWith('archive:'),loaded:i.naturalWidth>0}))`);console.log('check: images settled',images.length);
    assert.ok(images.length>0);assert.ok(images.every(i=>i.local&&i.loaded),'有离线头像或表情未能加载');assert.equal(network.length,0,'离线阅读发起了网络请求');
    const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const scrollMetrics=()=>evaluate(`(()=>{const s=document.querySelector('.main-scroll'),r=s.getBoundingClientRect();return {height:s.clientHeight,full:s.scrollHeight,top:s.scrollTop,viewport:innerHeight,overflow:getComputedStyle(s).overflowY,x:r.left+r.width/2,y:r.top+Math.min(200,r.height/2)}})()`);
    let metrics=await scrollMetrics();assert.ok(metrics.height<metrics.viewport&&metrics.full>metrics.height,'内容区必须限制在窗口内并形成真实滚动区域');assert.equal(metrics.overflow,'scroll');
    await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:metrics.x,y:metrics.y,deltaX:0,deltaY:650});await ready(`document.querySelector('.main-scroll').scrollTop>100`);const wheelScroll=(await scrollMetrics()).top;
    await evaluate(`{const s=document.querySelector('.main-scroll');s.scrollTop=s.scrollHeight;}`);await ready(`{const s=document.querySelector('.main-scroll');s.scrollTop+s.clientHeight>=s.scrollHeight-2}`);assert.ok(await evaluate(`document.querySelector('.reader-end').getBoundingClientRect().top<innerHeight`),'应能滚到帖子末尾');const readerEnd=(await scrollMetrics()).top;
    await click('[data-breadcrumb="library"]');await ready(`!!document.querySelector('.post-main')`);await click('[data-action="back"]');await ready(`document.querySelectorAll('.reader-floor').length===${post.floors.length}`);assert.ok(Math.abs((await scrollMetrics()).top-readerEnd)<3,'返回上一页应恢复阅读位置');
    await click('[data-breadcrumb="tool"]');await ready(`!!document.querySelector('.post-main')`);await click('[data-page="downloads"]');await ready(`document.querySelectorAll('.job-card').length===32`);metrics=await scrollMetrics();await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:metrics.x,y:metrics.y,deltaX:0,deltaY:650});await ready(`document.querySelector('.main-scroll').scrollTop>100`);const downloadWheel=(await scrollMetrics()).top;
    await evaluate(`{const s=document.querySelector('.main-scroll');s.scrollTop=s.scrollHeight;}`);assert.ok(await evaluate(`document.querySelector('.job-card:last-child').getBoundingClientRect().bottom<=innerHeight`),'下载任务列表应能滚到最后一项');
    await click('[data-breadcrumb="home"]');await ready(`!!document.querySelector('.tool-catalog')`);await click('[data-action="back"]');await ready(`document.querySelectorAll('.job-card').length===32`);
    const selectForum=value=>evaluate(`{const s=document.getElementById('forum-filter');s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}));}`);
    const search=(id,value)=>evaluate(`{const s=document.getElementById(${JSON.stringify(id)});s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('input',{bubbles:true}));}`);
    await selectForum('游戏');await ready(`document.querySelectorAll('.job-card').length===8`);
    await search('download-search','任务2 游戏');await ready(`document.querySelectorAll('.job-card').length===1`);
    assert.ok(await evaluate(`document.querySelector('.job-card').textContent.includes('任务2')`));
    await click('[data-filter="pending"]');await ready(`document.querySelectorAll('.job-card').length===1`);
    await click('[data-filter="saved"]');await ready(`document.querySelectorAll('.job-card').length===0&&!!document.querySelector('.empty-state')`);
    assert.equal(await evaluate(`document.getElementById('forum-filter').value`),'游戏');
    await click('[data-action="reset-catalog"]');await ready(`document.querySelectorAll('.job-card').length===32`);
    await selectForum('__unknown_forum__');await ready(`document.querySelectorAll('.job-card').length===8`);
    assert.ok(await evaluate(`document.querySelector('.forum-group-header').textContent.includes('待识别贴吧')`));
    await click('[data-page="library"]');await ready(`document.querySelectorAll('.post-card').length===4`);
    await selectForum('动漫');await search('library-search','春季 动漫');await ready(`document.querySelectorAll('.post-card').length===1`);
    await click('[data-filter="saved"]');await ready(`document.querySelectorAll('.post-card').length===0`);
    assert.equal(await evaluate(`document.getElementById('forum-filter').value`),'动漫');
    await click('[data-action="reset-catalog"]');await ready(`document.querySelectorAll('.post-card').length===4`);
    await click('[data-filter="saved"]');await ready(`document.querySelectorAll('.post-card').length===1`);
    await selectForum(post.forum);await click(`.post-main[data-id="${post.id}"]`);await ready(`!!document.querySelector('.reader-paper')`);
    await click('[data-action="back"]');await ready(`document.querySelectorAll('.post-card').length===1`);
    assert.equal(await evaluate(`document.getElementById('forum-filter').value`),post.forum);
    await click('[data-page="downloads"]');await ready(`document.querySelectorAll('.job-card').length===8`);
    assert.equal(await evaluate(`document.getElementById('forum-filter').value`),'__unknown_forum__');
    assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`));
    console.log('check: combined forum/search/status filters, unknown forums and view restoration passed');
    const report={postId:post.id,floors:post.floors.length,replies:post.floors.reduce((n,f)=>n+f.replies.length,0),renderedImages:images.length,allImagesLoaded:true,remoteRequests:network,scrollbar:true,readerWheelScroll:wheelScroll,readerEndReachable:true,downloadWheelScroll:downloadWheel,lastDownloadReachable:true,breadcrumbs:true,backRestoresPosition:true,forumGroups:true,combinedSearchAndStatus:true,unknownForums:true,independentListFilters:true,ok:true};await writeJSON(path.join(profile,'verification.json'),report);console.log(JSON.stringify(report));
  }finally{socket?.close();child.kill();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
