const {normalizeURL,cleanHTML}=require('./parse.cjs');
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function unwrap(response){const code=response.error_code??response.errno??response.no??0;if(Number(code)!==0)throw new Error(`贴吧读取失败（${code}）：${response.error_msg||response.errmsg||'请检查登录或安全验证'}`);return response.data||response;}
function userMap(data){const map=new Map();for(const user of Array.isArray(data.user_list)?data.user_list:Object.values(data.user_list||{}))map.set(String(user.id??user.user_id),user);if(data.thread?.author)map.set(String(data.thread.author.id),data.thread.author);return map;}
function userInfo(record,users){const user=record.author||users.get(String(record.author_id))||{};const portrait=user.portrait;return {author:String(user.name_show||user.show_nickname||user.name||user.user_name||'贴吧用户'),authorId:String(record.author_id||user.id||''),avatar:normalizeURL(portrait?`https://tb.himg.baidu.com/sys/portrait/item/${String(portrait).split('?')[0]}`:'')};}
function contentHTML(content,warnings=[]){return cleanHTML((Array.isArray(content)?content:[]).map(item=>{
  const type=Number(item.type),text=String(item.text||'');
  if(type===0)return escape(text).replace(/\r?\n/g,'<br>');
  if(type===1){const url=normalizeURL(item.link||text);return url?`<a href="${escape(url)}">${escape(text||url)}</a>`:escape(text);}
  if(type===2){const raw=String(item.text||'');const name=raw==='image_emoticon'?'image_emoticon1':raw;if(/^[a-zA-Z0-9_-]+$/.test(name))return `<img class="tieba-emoticon" src="https://tb2.bdstatic.com/tb/editor/images/client/${encodeURIComponent(name)}.png" alt="${escape(item.c||'表情')}">`;return escape('['+(item.c||text||'表情')+']');}
  if(type===3){const src=normalizeURL(item.origin_src||item.big_cdn_src||item.big_cdn_src_pc||item.cdn_src||item.src);if(src)return `<img src="${escape(src)}" alt="${escape(item.c||'原帖图片')}">`;warnings.push('原帖有一张图片未提供可下载地址');return '<span>［图片地址缺失］</span>';}
  if(type===4)return escape(text||'@贴吧用户');
  if(type===5){const url=normalizeURL(item.src||item.video_url||item.link);if(url&&/\.(mp4|webm)(?:\?|$)/i.test(url))return `<video controls src="${escape(url)}"></video>`;warnings.push('原帖视频没有直接媒体地址，已保留视频链接或文字');return url?`<a href="${escape(url)}">${escape(text||'查看原视频')}</a>`:escape(text||'［原帖视频］');}
  if(type===10){warnings.push('原帖包含语音，当前未获得可保存的直接音频地址');return escape('［语音 '+(item.during_time||'')+'］');}
  const image=normalizeURL(item.origin_src||item.cdn_src||item.src);if(image)return `<img src="${escape(image)}" alt="${escape(text||'原帖媒体')}">`;
  if(text)return escape(text).replace(/\r?\n/g,'<br>');
  warnings.push(`原帖包含尚未支持的富文本类型 ${type}`);return escape(`［富文本内容 ${type}］`);
}).join(''));}
function timestamp(value){const n=Number(value);return n>0?new Date(n*1000).toLocaleString('zh-CN',{hour12:false}):String(value||'');}
function parseReply(record,users,warnings){return {id:String(record.id||record.post_id||''),...userInfo(record,users),html:contentHTML(record.content,warnings),time:timestamp(record.time)};}
function parseModernPost(response,pn=1){
  const data=unwrap(response);if(!data.thread?.id||!data.first_floor&&!Array.isArray(data.post_list))throw new Error('贴吧新版数据格式未识别');
  const current=Number(data.page?.current_page||pn);if(current!==pn)throw new Error(`贴吧返回第 ${current} 页，预期第 ${pn} 页，已停止以免遗漏内容`);
  const users=userMap(data),warnings=[];const first=data.first_floor;const records=[...(pn===1&&first?.id?[first]:[]),...(data.post_list||[])];const floors=[];const seen=new Set();const opId=String(data.thread.author?.id||first?.author_id||'');
  for(const record of records){const id=String(record.id||'');if(!/^\d+$/.test(id)||seen.has(id)||record.isAdvert)continue;seen.add(id);const group=record.sub_post_list;const sub=Array.isArray(group)?group:(group?.sub_post_list||[]);const info=userInfo(record,users);floors.push({id,number:Number(record.floor||1),...info,html:contentHTML(record.content,warnings),time:timestamp(record.time),isOp:info.authorId===opId,replyCount:Number(record.sub_post_number||sub.length),replies:sub.map(r=>parseReply(r,users,warnings)),replyCursor:Number(group?.page?.offset||sub.length)});if(record.is_fold&&!record.content?.length)warnings.push(`${record.floor} 楼内容被折叠且未返回正文`);}
  if(!floors.length)throw new Error(`第 ${pn} 页未返回可存档的楼层`);
  if(Number(data.thread.is_partial_visible)===1)warnings.push('贴吧标记此帖仅部分可见，已保存当前账号可读取的内容');
  const pageCount=Math.max(1,Number(data.page?.total_page||1));
  return {title:String(data.thread.title||first?.title||`帖子 ${data.thread.id}`),forum:String(data.forum?.name||data.display_forum?.name||''),forumId:String(data.forum?.id||''),author:String(data.thread.author?.name_show||data.thread.author?.name||floors[0].author),authorId:opId,pageCount,floors,warnings,modern:true};
}
function parseModernReplies(response,pn=1){const data=unwrap(response);if(!Array.isArray(data.post_list))throw new Error('贴吧新版楼中楼数据未识别');const users=userMap(data),warnings=[];const hasMore=!!Number(data.page?.has_more||0);return {items:data.post_list.map(r=>parseReply(r,users,warnings)),pageCount:hasMore?pn+1:pn,cursor:Number(data.page?.offset||0),hasMore,warnings};}
module.exports={unwrap,contentHTML,parseModernPost,parseModernReplies};
