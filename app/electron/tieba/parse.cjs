const cheerio=require('cheerio');
const sanitize=require('sanitize-html');
const ALLOWED_TAGS=['p','br','b','strong','i','em','u','s','blockquote','pre','code','ul','ol','li','a','img','span','div','video','source'];
function normalizeURL(value,base='https://tieba.baidu.com/'){
  if(typeof value!=='string'||!value.trim())return '';
  try{const u=new URL(value,base);if(!['http:','https:','archive:'].includes(u.protocol))return '';if(u.protocol==='http:')u.protocol='https:';if(u.hostname==='tb.himg.baidu.com')u.hostname='himg.bdimg.com';if(u.hostname==='tb2.bdstatic.com'&&u.pathname==='/tb/editor/images/client/image_emoticon.png')u.pathname='/tb/editor/images/client/image_emoticon1.png';return u.href;}catch{return '';}
}
function cleanHTML(value){
  const $=cheerio.load(value||'',null,false);
  $('img').each((_,e)=>{const img=$(e);const src=normalizeURL(img.attr('data-original')||img.attr('data-tb-lazyload')||img.attr('bpic')||img.attr('original')||img.attr('src'));if(src){img.attr('src',src);if(src.includes('/editor/images/'))img.attr('class','tieba-emoticon');}else img.remove();});
  $('a').each((_,e)=>{$(e).attr('href',normalizeURL($(e).attr('href')));});
  return sanitize($.html(),{allowedTags:ALLOWED_TAGS,allowedAttributes:{a:['href','title'],img:['src','alt','title','class'],video:['src','controls','poster'],source:['src','type'],span:['class'],div:['class']},allowedClasses:{img:['tieba-emoticon']},allowedSchemes:['https','archive'],allowProtocolRelative:false,disallowedTagsMode:'discard'});
}
function field(value){try{return JSON.parse(value||'{}');}catch{return {};}}
function text(node){return node.text().replace(/\s+/g,' ').trim();}
function pagesFromLinks($,pattern){let max=1;$(pattern).each((_,e)=>{const n=Number(new URL($(e).attr('href')||'', 'https://tieba.baidu.com').searchParams.get('pn'));if(Number.isInteger(n)&&n>max&&n<100000)max=n;});return max;}
function threadId(value){if(typeof value!=='string')throw new Error('请输入贴吧帖子链接或编号');const v=value.trim();if(/^\d{5,20}$/.test(v))return v;let u;try{u=new URL(v);}catch{throw new Error('请输入正确的贴吧帖子链接');}if(!['tieba.baidu.com','www.tieba.com'].includes(u.hostname)||!['https:','http:'].includes(u.protocol))throw new Error('仅支持百度贴吧的帖子链接');const m=u.pathname.match(/^\/p\/(\d{5,20})\/?$/);if(!m)throw new Error('帖子链接应类似 https://tieba.baidu.com/p/123456789');return m[1];}
function parseFavorites(html){
  const $=cheerio.load(html);const values=new Map();
  const container=$('.favth-list,.favthread_list,.storethread_list,.thread_list,.i_main,.i_content,#thread_list');
  const scope=container.length?container:$('body');
  scope.find('a[href]').each((_,el)=>{const a=$(el);const url=normalizeURL(a.attr('href'));if(!url)return;let id;try{id=threadId(url);}catch{return;}const title=(a.attr('title')||text(a)).trim();if(!title||/^(回复|查看|最后回复|\d+)$/.test(title))return;const row=a.closest('li,tr,.favth-item,.favth_list_item,.thread_item');const forum=text(row.find('a[href*="/f?"]').first()).replace(/吧$/,'');const previous=values.get(id);if(!previous||title.length>previous.title.length)values.set(id,{id,title,forum,url:`https://tieba.baidu.com/p/${id}`});});
  const body=text($('body'));
  const empty=/暂无收藏|还没有收藏|没有收藏|尚未收藏|收藏夹为空/.test(body);
  if(!values.size&&!empty)throw new Error(/登录|登陆|验证码|安全验证/.test(body)?'未读取到收藏列表。请在账号窗口完成登录或安全验证后重试。':'收藏页格式未识别，未覆盖本地收藏。请打开收藏网页检查后重试。');
  return {items:[...values.values()],pages:pagesFromLinks($,'a[href*="storethread"][href*="pn="],.pagination a,.pager a,.pagination-default a'),empty};
}
function parsePost(html,meta={},id=''){
  const $=cheerio.load(html);const floors=[];
  $('.l_post[data-field],.j_l_post[data-field]').each((_,el)=>{
    const node=$(el),data=field(node.attr('data-field')),content=data.content||{},author=data.author||{};
    const pid=String(content.post_id||node.attr('data-pid')||'');if(!/^\d+$/.test(pid))return;
    const body=node.find('.d_post_content,.j_d_post_content').first();
    const name=String(author.user_nickname||author.user_name||text(node.find('.p_author_name,.d_name a').first())||'贴吧用户');
    const tail=node.find('.tail-info').map((_,e)=>text($(e))).get();
    const avatarNode=node.find('.p_author_face img,.p_author img,.d_author img').first();
    const portrait=author.portrait||'';
    const avatar=normalizeURL(avatarNode.attr('data-tb-lazyload')||avatarNode.attr('src')||(portrait?`https://tb.himg.baidu.com/sys/portrait/item/${portrait}`:''));
    const number=Number(content.post_no||tail.find(t=>/^\d+楼$/.test(t))?.replace('楼','')||floors.length+1);
    const replies=parseReplies(node.find('.j_lzl_container,.lzl_container_main,.core_reply_content').html()||'').items;
    floors.push({id:pid,number,author:name,authorId:String(author.user_id||''),avatar,html:cleanHTML(body.html()),time:String(content.date||tail.find(t=>/\d{4}-\d{2}-\d{2}/.test(t))||''),isOp:!!author.is_lz,replyCount:Math.max(Number(content.comment_num||0),replies.length),replies});
  });
  if(!floors.length){const body=text($('body'));if(/不存在|已被删除|已被屏蔽|无法访问/.test(body))throw new Error('帖子不存在、已删除或当前账号无权访问');if(/验证码|安全验证|访问验证/.test(body))throw new Error('贴吧要求安全验证，请在账号窗口打开帖子完成验证后重试');throw new Error('未识别到帖子楼层；可能需要登录，或贴吧页面结构已变化');}
  const title=String(meta.title||$('.core_title_txt').attr('title')||text($('.core_title_txt').first())||$('title').text().replace(/_.*$/,'')||`帖子 ${id}`);
  const forum=String(meta.forum||text($('.card_title_fname,.card_title_fname a').first()).replace(/吧$/,''));
  let pageCount=Math.max(Number(meta.pageCount||1),pagesFromLinks($,'.pb_list_pager a,.l_pager a'));
  const counters=$('.l_reply_num .red').map((_,e)=>Number(text($(e)))).get().filter(Number.isFinite);if(counters.length>1)pageCount=Math.max(pageCount,counters[counters.length-1]);
  const opId=String(meta.authorId||floors.find(f=>f.number===1)?.authorId||'');
  for(const floor of floors)floor.isOp=floor.isOp||floor.number===1||!!(opId&&floor.authorId===opId);
  return {title,forum,forumId:String(meta.forumId||''),author:String(meta.author||floors[0].author),authorId:opId,pageCount,floors};
}
function parseReplies(html){
  const $=cheerio.load(html);const items=[];
  $('.lzl_single_post,.j_lzl_s_p').each((_,el)=>{const n=$(el),data=field(n.attr('data-field'));const content=n.find('.lzl_content_main').first();if(!content.length)return;const id=String(data.spid||data.post_id||n.attr('data-spid')||'');if(!/^\d+$/.test(id))return;const author=String(data.showname||data.user_name||text(n.find('.j_user_card,.lzl_p_p a,.lzl_content_author').first())||'贴吧用户');const image=n.find('.lzl_p_p img,img').first();items.push({id,author,avatar:normalizeURL(image.attr('data-tb-lazyload')||image.attr('src')),html:cleanHTML(content.html()),time:text(n.find('.lzl_time').first())});});
  let pageCount=pagesFromLinks($,'.lzl_pages a,.j_pager a,a[href*="/p/comment"]');
  const total=Number($('.lzl_pages').attr('data-total-page')||0);pageCount=Math.max(pageCount,total);
  return {items,pageCount};
}
function parseCommentJSON(json){
  if(json.errno&&Number(json.errno)!==0)throw new Error(`楼中楼接口返回错误 ${json.errno}`);
  const data=json.data||{};const users=data.user_list||{};const groups=data.comment_list||{};const output={};
  for(const [pid,group] of Object.entries(groups)){
    if(!group||typeof group!=='object')continue;
    const items=Array.isArray(group)?group:(group.comment_info||[]);
    output[pid]={count:Number(group.comment_num||items.length),items:items.map(c=>{const u=users[c.user_id]||{};const portrait=c.portrait||u.portrait;return{id:String(c.comment_id||c.spid||c.post_id||''),author:String(c.show_nickname||c.username||c.user_name||u.user_nickname||u.user_name||'贴吧用户'),avatar:normalizeURL(portrait?`https://tb.himg.baidu.com/sys/portrait/item/${portrait}`:''),html:cleanHTML(c.content||''),time:c.now_time?new Date(Number(c.now_time)*1000).toLocaleString('zh-CN',{hour12:false}):String(c.time||'')};}).filter(c=>/^\d+$/.test(c.id))};
  }
  return output;
}
module.exports={threadId,normalizeURL,cleanHTML,parseFavorites,parsePost,parseReplies,parseCommentJSON};
