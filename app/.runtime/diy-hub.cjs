// 无界面跑 Galgame 情报扫描（外部分析模式）：只抓取，不调用 DSH。
// 用法：node diy-hub.cjs <list|import|dlsite>
const path=require('node:path');
const fs=require('node:fs');
const {GalgameHub}=require(path.join(__dirname,'..','electron','galgame','engine.cjs'));
const ROOT=path.join(__dirname,'schedule-hub');
const DAY=86400000;
(async()=>{
 const mode=process.argv[2]||'list';
 const hub=new GalgameHub({root:ROOT,emit:()=>{},auto:false});
 await hub.init();
 await hub.configure({analysisMode:'external',analyze:true,automatic:false});
 const data=hub.data;

 if(mode==='import'){
  const outbox=path.join(ROOT,'outbox');
  const n=fs.existsSync(outbox)?fs.readdirSync(outbox).filter(f=>f.endsWith('.json')).length:0;
  if(!n){console.log('outbox 为空，无需接入');await hub.dispose();return;}
  await hub.importExternal();
  console.log('已接入:',hub.phase);
  await hub.dispose();return;
 }

 const now=Date.now();
 if(mode==='dlsite'){
  if(data.lastDlsiteScan&&now-data.lastDlsiteScan<DAY){
   console.log('DLsite 距上次扫描不足 24 小时，跳过（上次：'+new Date(data.lastDlsiteScan).toISOString()+'）');
   await hub.dispose();return;
  }
 }

 let last='';
 const timer=setInterval(()=>{if(hub.phase!==last){last=hub.phase;console.error('[进度]',hub.phase);}},1000);
 const kick=async()=>{hub.start(mode==='dlsite'?'dlsite':'bugbug');await hub.task;};
 // 预检：本机走 TUN 代理时 DNS 回假 IP（198.18.x.x）才算代理已接管；
 // 若解析到真实 IP，直连会被 RST（ECONNRESET），此时先等代理把 DNS 接回去再跑
 const dns=require('node:dns').promises;
 const HOST=mode==='dlsite'?'www.dlsite.com':'www.bugbug.news';
 const dnsReady=async()=>{
  for(let i=0;i<2;i++){
   try{
    const a=await dns.lookup(HOST,{all:true});
    const addrs=a.map(x=>x.address);
    if(addrs.some(x=>x.startsWith('198.18.')||x.startsWith('198.19.'))||process.env.GALGAME_MOBILE==='1'){console.log('[预检] '+HOST+' → '+addrs[0]+'（可连）');return true;}
    console.log('[预检] '+HOST+' → '+addrs.join(',')+'（真实 IP，代理未接管）');
   }catch(e){console.log('[预检] DNS 查询失败：'+e.message);}
   if(i<1)await new Promise(r=>setTimeout(r,5000));
  }
  console.log('[预检] 等待超时，仍按直连尝试');
  return false;
 };
 await dnsReady();
 // 抓取失败多为代理节点切换时的瞬时断档，重试三轮（15s / 45s / 90s），别让一整天的新作资讯直接作废
 const DELAYS=[4000,10000,20000];
 for(let i=0;i<=DELAYS.length;i++){
  try{await kick();}catch(e){console.error('扫描异常:',e.message);}
  if(!data.lastError)break;
  if(i===DELAYS.length){console.error('[重试] 已达上限，放弃本次：'+data.lastError);break;}
  console.error('[重试] 第 '+(i+1)+' 轮失败：'+data.lastError+'；'+(DELAYS[i]/1000)+' 秒后再试');
  await new Promise(r=>setTimeout(r,DELAYS[i]));
  data.lastError='';
 }
 console.error('[重试结果]',data.lastError||'成功');
 clearInterval(timer);

 const inbox=path.join(ROOT,'inbox');
 const files=fs.existsSync(inbox)?fs.readdirSync(inbox).filter(f=>f.endsWith('.json')):[];
 console.log('扫描阶段:',hub.phase,'| 错误:',data.lastError||'无');
 console.log('待分析条目:',files.length);
 for(const f of files){
  const j=JSON.parse(fs.readFileSync(path.join(inbox,f),'utf8'));
  console.log('  '+j.callId+' | '+j.source+' | '+String(j.title).slice(0,50)+' | 正文 '+(j.body||'').length+' 字'+(j.wantsDaily?' | 需日报':''));
 }
 await hub.dispose();
})().catch(e=>{console.error('ERROR',e.message);process.exit(1);});
