const cheerio=require('cheerio');
const crypto=require('node:crypto');
const GAME_TYPES=new Set(['ADV','DNV','RPG','SLN','ACN','STG','QIZ','TBL','TYP','PZL','ETC']);
const RANKINGS=[['day','日榜',30],['week','周榜',50],['month','月榜',50],['year','年榜',100],['total','累计榜',100]];
const text=x=>String(x||'').replace(/\s+/g,' ').trim();
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const normal=x=>text(x).normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu,'');
function dayKey(ms=Date.now()){return new Date(ms+8*3600000).toISOString().slice(0,10);}
function validDay(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00+08:00'))&&dayKey(Date.parse(value+'T00:00:00+08:00'))===value;}
function absolute(value,base){if(typeof value!=='string'||!value.trim())return '';try{const u=new URL(value,base);return u.protocol==='https:'?u.href:'';}catch{return '';}}
function dateFrom(value){const m=text(value).match(/(20\d{2})[年/.\-](\d{1,2})[月/.\-](\d{1,2})/);if(!m)return '';const day=`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;return validDay(day)?day:'';}
function imageOf($node,base){const $img=$node.find('img').first();const candidates=[$img.attr('data-src'),$img.attr('data-original'),$img.attr('src')];return candidates.map(u=>absolute(u,base)).find(u=>u&&!u.startsWith('data:'))||'';}
function parseRanking(html,period,url){
 const $=cheerio.load(html),rows=[];if(!$('#ranking_table').length)throw new Error('DLsite 未返回正常排行榜，可能需要在来源窗口完成网站验证');
 $('#ranking_table tr').each((_,row)=>{
  const node=$(row),attr=node.find('input.__product_attributes').first(),id=(attr.attr('id')||'').match(/RJ\d+/)?.[0];
  if(!id)return;const form=(node.find('.work_category').attr('class')||'').match(/type_([A-Z0-9]+)/)?.[1];
  if(!GAME_TYPES.has(form))return;
  const title=text(node.find('.work_name a[href*="product_id"]').first().text());
  if(!title)throw new Error('DLsite 榜单商品缺少标题，未将空记录入库');
  const tags=node.find('a[href*="/genre/"]').map((_,a)=>text($(a).text())).get().filter(Boolean);
  const rank=Number(text(node.find('.rank_no').first().text()).replace(/[^\d]/g,''));
  if(!rank)throw new Error('DLsite 榜单缺少原始排名');
  rows.push({id,source:'dlsite',title,url:`https://www.dlsite.com/maniax/work/=/product_id/${id}.html`,coverUrl:imageOf(node.find('.work_thumb').first(),url),studio:text(node.find('.maker_name').first().text()),original:text(node.find('.work_text').first().text()),tags:[...new Set(tags)],gameType:form,releaseDate:dateFrom(node.find('.sales_date').text()),ranks:{[period]:rank}});
 });
 const next=$('a[rel="next"],.page_link a,.pagination a').map((_,a)=>absolute($(a).attr('href'),url)).get().find(h=>h&&(/(?:[?&]page=|\/page\/)/.test(h)));
 return {rows,next:next||'',rawCount:$('#ranking_table .rank_no').length};
}
function parseProduct(html,url){
 const $=cheerio.load(html);const title=text($('#work_name').text());if(!title)throw new Error('商品页未返回作品标题，可能需要网站验证');
 const content=$('.work_parts_area').first().clone();content.find('script,style,nav,iframe').remove();
 const dates=[];$('#work_outline tr').each((_,r)=>{if($(r).find('th').text().includes('販売日'))dates.push(dateFrom($(r).find('td').text()));});
 const tags=$('#work_outline a[href*="/genre/"]').map((_,a)=>text($(a).text())).get();
 return {title,original:text(content.text()).slice(0,1000),body:text(content.text()).slice(0,24000),releaseDate:dates.find(Boolean)||'',tags,coverUrl:absolute($('#work_image_main').attr('src')||$('meta[property="og:image"]').attr('content'),url)};
}
function parseBugList(html,url){
 const $=cheerio.load(html),items=[],seen=new Set();
 const cards=$('article .kanren:not(.pop-box) > dl,article .st-continuation-post');
 (cards.length?cards:$('article')).each((_,a)=>{
  const node=$(a),link=node.find('h2 a,h3 a,.entry-title a,a.st-box-a').first(),href=absolute(link.attr('href'),url);
  if(!href||!/^https:\/\/www\.bugbug\.news\/[^/?]+\/\d+\/?$/.test(href)||seen.has(href))return;
  const title=text(link.text())||text(node.find('h2,h3,.entry-title').first().text()),date=dateFrom(node.find('time').attr('datetime')||node.find('time,.post-date,.entry-date,.post_date,.blog_info').first().text()||node.text());
  if(!title)return;seen.add(href);items.push({url:href,title,date,coverUrl:imageOf(node,url)});
 });
 // Some WordPress list themes use linked blocks instead of <article>.
 if(!items.length)$('a[href]').each((_,a)=>{const n=$(a),href=absolute(n.attr('href'),url),title=text(n.find('h2,h3,.entry-title').text());if(title&&/^https:\/\/www\.bugbug\.news\/[^/?]+\/\d+\/?$/.test(href)&&!seen.has(href)){seen.add(href);items.push({url:href,title,date:dateFrom(n.text()),coverUrl:imageOf(n,url)});}});
 const next=absolute($('a.next.page-numbers,a[rel="next"]').first().attr('href'),url);
 const monthTags=$('a[href*="/tag/"]').map((_,a)=>({url:absolute($(a).attr('href'),url),label:text($(a).text())})).get().filter(x=>/(20\d{2})年\s*\d{1,2}月/.test(x.label));
 if(!items.length&&!/検索結果.*ありません|見つかりません|Nothing Found|No posts found/.test($.text()))throw new Error('BugBug 列表结构未识别，未推进扫描时间');
 return {items,next,monthTags};
}
function parseBugArticle(html,url){
 const $=cheerio.load(html),content=$('.entry-content').first().clone();
 if(!content.length)throw new Error('BugBug 正文未找到，未交给 DSH');
 content.find('script,style,nav,aside,footer,iframe,.sharedaddy').remove();
 const title=text($('h1.entry-title,h1').first().text());const body=text(content.text());if(!title||body.length<30)throw new Error('BugBug 文章正文不完整');
 const published=$('meta[property="article:published_time"]').attr('content')||$('time').first().attr('datetime')||'';
 const quotes=[...new Set([...title.matchAll(/[『「]([^』」]{2,180})[』」]/g)].map(m=>m[1]))];
 return {id:'bug-'+(url.match(/\/(\d+)\/?$/)?.[1]||hash(url).slice(0,16)),source:'bugbug',url,title,body:body.slice(0,32000),original:body.slice(0,500),publishedAt:published,releaseDate:'',tags:[],gameType:'',studio:'',coverUrl:absolute($('meta[property="og:image"]').attr('content'),url)||imageOf(content,url),candidateTitles:quotes,contentHash:hash(body)};
}
class Sources{
 constructor(fetcher=globalThis.fetch){this.fetcher=fetcher;}
 async request(url,options={}){
  const u=new URL(url);const allowed=['www.dlsite.com','www.bugbug.news','bugbug.news','api.vndb.org'];
  if(u.protocol!=='https:'||!allowed.includes(u.hostname))throw new Error('不支持的资料来源地址');
  const signal=options.signal;signal?.throwIfAborted();
  let response;
  try{
   response=await this.fetcher(url,{...options,signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(35000)]),headers:{'User-Agent':'MonsterToolbox/0.3 personal-news','Accept-Language':'ja',...options.headers}});
  }catch(e){
   if(signal?.aborted)throw e;
   const cause=e.cause||{};
   if(e.name==='TimeoutError'||cause.name==='TimeoutError')throw new Error(`来源超时（35 秒无响应）：${u.hostname}`);
   const detail=cause.code||cause.message||'网络不可达';
   throw new Error(`来源连接失败（${detail}）：${u.hostname}`);
  }
  if(response.url&&!allowed.includes(new URL(response.url).hostname))throw new Error('来源跳转到未允许的地址');
  if(!response.ok||response.status===202)throw new Error(`来源暂不可读（HTTP ${response.status}）；请打开来源窗口检查验证后重试`);
  const bytes=await response.arrayBuffer();if(bytes.byteLength>12*1024*1024)throw new Error('来源响应超出大小限制');
  const body=new TextDecoder().decode(bytes);if(!body.trim())throw new Error('来源返回空内容，未推进扫描');return body;
 }
 async ranking(period,limit,signal,progress){
  if(!RANKINGS.some(r=>r[0]===period))throw new Error('无效的榜单');
  const term=period;
  let url=`https://www.dlsite.com/maniax/ranking/${term}?category=game`,seen=new Set(),rows=[];
  for(let page=0;url&&page<10&&rows.length<limit;page++){
   signal?.throwIfAborted();progress?.(`读取 ${RANKINGS.find(r=>r[0]===period)[1]}，已取得 ${rows.length} 个游戏`);
   const parsed=parseRanking(await this.request(url,{signal}),period,url);let added=0;
   for(const row of parsed.rows)if(!seen.has(row.id)){seen.add(row.id);rows.push(row);added++;}
   if(!added&&page)throw new Error('DLsite 分页重复，已停止，保留已读取资料');
   url=parsed.next;if(url)await new Promise(resolve=>setTimeout(resolve,700));
  }
  if(!rows.length)throw new Error('该榜单未读取到游戏，不能将空响应视为扫描成功');
  return rows.slice(0,limit);
 }
 async product(game,signal){return parseProduct(await this.request(game.url,{signal}),game.url);}
 async bugList(url,signal){return parseBugList(await this.request(url,{signal}),url);}
 // 官方 REST 接口：当天发布的文章立刻可见，不受「速報搜索页/月份标签页」滞后影响
 // 只取 galgame 相关分类：191 = 美少女ゲーム，192 = 同人ゲーム（アニメ/コミック/フィギュア 等不取）
 async wpPosts(limit=60,signal){
  const count=Math.max(1,Math.min(100,Number(limit)||60));
  const list=JSON.parse(await this.request(`https://www.bugbug.news/wp-json/wp/v2/posts?per_page=${count}&categories=191,192&_fields=date,link,title`,{signal}));
  if(!Array.isArray(list))return [];
  const items=[];
  for(const post of list){
   const href=absolute(post&&post.link,'https://www.bugbug.news/');
   const title=text(post&&post.title&&post.title.rendered);
   const date=dateFrom(post&&post.date)||text(post&&post.date).slice(0,10);
   if(!href||!title||!validDay(date))continue;
   if(!/\/\d+\/?$/.test(href))continue;
   items.push({url:href,title,date,coverUrl:''});
  }
  return items;
 }
 async article(item,signal){return parseBugArticle(await this.request(item.url,{signal}),item.url);}
 async vndb(title,signal,id){
  if(!id&&!text(title))return [];
  const query={filters:id?['id','=',id]:['search','=',text(title).slice(0,200)],fields:'title,alttitle,titles.title,released,image.url,image.thumbnail,developers.name,relations.id,relations.title,relations.released,relations.relation,relations.relation_official',results:5};
  const result=JSON.parse(await this.request('https://api.vndb.org/kana/vn',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(query),signal}));
  return result.results||[];
 }
}
module.exports={Sources,RANKINGS,GAME_TYPES,parseRanking,parseProduct,parseBugList,parseBugArticle,dayKey,validDay,dateFrom,normal,hash,text};
