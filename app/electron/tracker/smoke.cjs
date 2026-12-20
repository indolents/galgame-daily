const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(main,tracker,store,consoleErrors,browser){
  const dir=path.join(store.root,'checks');await fs.mkdir(dir,{recursive:true});
  const js=code=>main.webContents.executeJavaScript(code);
  const screenshot=async name=>{await pause(250);await fs.writeFile(path.join(dir,name+'.png'),(await main.webContents.capturePage()).toPNG());};
  const click=async selector=>{await js(`document.querySelector(${JSON.stringify(selector)}).click()`);await pause(300);};
  const report={synthetic:true,checks:[]};
  const check=(name,value)=>{assert.ok(value,name);report.checks.push(name);};
  if(process.argv.includes('--tracker-recovery-check')){
    check('启动已恢复原批次 11 条判断，无待确认调用',!tracker.data.call&&Object.values(tracker.data.records).filter(r=>r.titleJudgedAt).length===11);
    check('漏掉的标题仍待单独补判',tracker.data.records['11171136012']?.stage==='title'&&tracker.data.records['11171136012']?.titleSingle===true);
    check('恢复按 995 token 结算，无额外模型调用',tracker.view().usage===995&&!tracker.runner.child);
  }
  await click('[data-tool="galgame-tracker"][data-page="recommendations"]');
  check('推荐页可打开',await js('document.querySelector("h2").textContent.includes("值得看的帖子")'));
  await screenshot('tracker-empty');
  await click('[data-tool="galgame-tracker"][data-page="tracker-settings"]');
  check('标题提示词包含新作讨论',await js('document.querySelector("textarea[name=titlePrompt]").value.includes("新作讨论")'));
  await js('document.querySelector("input[name=initialDays]").value="4"');await click('[data-action="module:save"]');
  check('设置通过真实 IPC 保存',tracker.data.config.initialDays===4);
  await screenshot('tracker-settings');
  if(process.argv.includes('--tracker-offline')){
    tracker.data.records['799999']={id:'799999',title:'离线测试：去水步骤失败',stage:'content'};
    tracker.data.call={id:'tracker-00000000-0000-0000-0000-000000000000',stage:'floors',postIds:['799999'],failure:'输出 token 上限耗尽，未生成完整结果',startedAt:Date.now()};tracker.changed();
    await click('[data-tool="galgame-tracker"][data-page="tracking"]');
    check('失败提示显示原帖子、楼层去水和明确失败原因',await js('document.querySelector(".main-scroll").textContent.includes("离线测试：去水步骤失败")&&document.querySelector(".main-scroll").textContent.includes("楼层去水")&&document.querySelector("[data-action=\\"module:retry-uncertain\\"]").textContent.includes("重试失败步骤")'));
    tracker.running=true;tracker.changed();await pause(300);
    check('处理中不把当前调用显示为未知中断',await js('!document.querySelector("[data-action=\\"module:retry-uncertain\\"]")'));
    tracker.running=false;tracker.data.call=null;delete tracker.data.records['799999'];tracker.changed();
  }
  if(!process.argv.includes('--tracker-offline')){
  const connection=await tracker.connection();check('Electron 内可启动真实 DSH 并握手',connection.ok);
  report.connection=connection;
  // Verify real list reads through Electron's own Tieba Session, without copying cookies.
  const actualList=await tracker.list(1,new AbortController().signal);
  check('真实 galgame 列表通过 Electron Session 读取',actualList.posts.length>0&&actualList.forum.toLowerCase()==='galgame');
  report.liveList={count:actualList.posts.length,normal:actualList.posts.filter(p=>!p.isTop).length};
  // Only these two explicitly synthetic posts are sent to the model.
  const now=Date.now();tracker.list=async()=>({posts:[{id:'900000000001',title:'【虚构测试】新作《示例小镇》正式公布，介绍分支叙事系统',createdAt:now-1000,forum:'galgame',isTop:false},{id:'900000000002',title:'【虚构测试】游戏打不开，缺少 DLL 怎么安装运行库',createdAt:now-2000,forum:'galgame',isTop:false}],hasMore:false});
  tracker.adapter={async post(){return {forum:'galgame',pageCount:1,floors:[{id:'synthetic-image',number:1,isOp:true,html:'<img src="https://example.invalid/fixture.png">'},{id:'synthetic-text',number:2,isOp:true,html:'<p>这是虚构新作公告的测试样例。新作《示例小镇》公布，故事发生在架空小镇，采用多分支叙事系统。不同选择改变故事结构，开发组公布了背景设定和系统介绍。这里分享新作消息与作品介绍。</p>'},{id:'synthetic-sticker',number:3,isOp:false,html:'😀😀'}]};}};
  await tracker.configure({includePinned:false});await tracker.launch({});
  report.liveDsh={usage:tracker.view().usage,recommendations:tracker.view().recommendations.length,pending:tracker.view().pending,error:tracker.view().lastError};
  check('真实 DSH 标题与正文分阶段返回',!tracker.view().lastError&&tracker.view().pending===0&&tracker.view().usage>0);
  const usage=tracker.view().usage;await tracker.launch({});check('相同 ID 再次扫描不增加模型 token',tracker.view().usage===usage);
  }
  const now=Date.now();
  await click('[data-tool="galgame-tracker"][data-page="tracking"]');await screenshot('tracker-progress');
  // UI overflow/escaping checks use clearly labelled offline cards only.
  for(let i=0;i<55;i++)tracker.data.recommendations[String(800000+i)]={id:String(800000+i),title:`【离线界面样例 ${i+1}】新作与游戏经历交流 <script>`,category:'界面测试',summary:'这是明确标注的离线样例，用于验证长列表、文字转义与滚动。',createdAt:now-i*1000,reportedAt:now,floorCount:50,filtered:12};
  tracker.changed();await pause(300);await click('[data-tool="galgame-tracker"][data-page="recommendations"]');
  check('推荐页不执行帖子中的标记',await js('document.querySelectorAll(".tracker-recommendation script").length===0'));
  check('首屏按 30 条分批展示',await js('document.querySelectorAll(".tracker-recommendation").length===30'));
  if(browser&&process.argv.includes('--tracker-offline')){
    const ses=browser.session;
    await ses.cookies.set({url:'https://tieba.baidu.com',name:'toolbox_reader_test',value:'shared-session',secure:true});
    await ses.protocol.handle('https',request=>new Response('<!doctype html><title>离线贴吧阅读测试</title><h1>原帖 '+new URL(request.url).pathname+'</h1><a target="_blank" href="https://tieba.baidu.com/p/800002">另一篇原帖</a>',{headers:{'content-type':'text/html; charset=utf-8'}}));
    const ready=async condition=>{const end=Date.now()+10000;while(!await condition()){if(Date.now()>end)throw new Error('阅读窗口等待超时');await pause(60);}};
    try{
      await click('[data-post-id="800001"] [data-action="module:open"]');
      await ready(async()=>browser.window&&!browser.window.webContents.isLoading()&&await browser.window.webContents.executeJavaScript('document.body.textContent.includes("/p/800001")'));
      const win=browser.window;
      check('原帖入口通过 IPC 打开工具箱内窗口并共用贴吧会话',win.webContents.session===ses);
      check('内置阅读能读取同一会话已有的登录域 cookie',await win.webContents.executeJavaScript('document.cookie.includes("toolbox_reader_test=shared-session")'));
      check('远程原帖没有工具箱桥接或 Node 权限',await win.webContents.executeJavaScript('typeof require==="undefined"&&typeof window.toolbox==="undefined"'));
      await win.webContents.executeJavaScript('document.querySelector("a").click()');
      await ready(async()=>win.webContents.getURL().includes('/p/800002')&&!win.webContents.isLoading());
      check('贴吧的新窗口链接在同一阅读窗口中打开',browser.window===win);
      win.close();await pause(100);
      check('关闭原帖保留工具箱和已有登录状态',!main.isDestroyed()&&(await ses.cookies.get({name:'toolbox_reader_test'})).length===1);
    }finally{browser.dispose();await ses.protocol.unhandle('https');await ses.cookies.remove('https://tieba.baidu.com','toolbox_reader_test');}
  }
  await click('[data-post-id="800000"] [data-action="module:mark-read"]');
  check('点击已阅后原卡片显示已阅标记',await js('document.querySelector("[data-post-id=\\"800000\\"] .tracker-read-mark").textContent==="已阅"'));
  check('已阅通过真实 IPC 持久化',!!tracker.data.recommendations['800000'].readAt);
  await click('[data-post-id="800000"] [data-action="module:delete-recommendation"]');
  check('删除后卡片移除且保留防重复标记',await js('!document.querySelector("[data-post-id=\\"800000\\"]")')&&!!tracker.data.recommendations['800000'].deletedAt);
  await screenshot('tracker-recommendations');await click('[data-action="module:more"]');
  check('可以展开更多推荐',await js('document.querySelectorAll(".tracker-recommendation").length>=54'));
  check('长推荐列表可以滚动到底',await js('(()=>{const s=document.querySelector(".main-scroll");s.scrollTop=s.scrollHeight;return s.scrollTop>0&&s.scrollHeight-s.scrollTop-s.clientHeight<3})()'));
  check('没有界面脚本错误',consoleErrors.length===0);report.consoleErrors=consoleErrors;
  await fs.writeFile(path.join(dir,'tracker-checks.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({success:true,checks:report.checks.length,liveDsh:report.liveDsh,dir}));
}
module.exports={run};
