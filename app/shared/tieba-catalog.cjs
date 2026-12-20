const UNKNOWN_FORUM='__unknown_forum__';
function normalizeForum(value){return typeof value==='string'?value.trim():'';}
function forumLabel(value){const name=normalizeForum(value);return name?(name.endsWith('吧')?name:name+'吧'):'待识别贴吧';}
function forumFor(item,posts=[],favorites=[]){return normalizeForum(item.forum)||normalizeForum(posts.find(p=>p.id===(item.postId||item.id))?.forum)||normalizeForum(favorites.find(p=>p.id===(item.postId||item.id))?.forum);}
function matchesSearch(query,...values){const text=values.filter(v=>v!==undefined&&v!==null).join(' ').toLocaleLowerCase();return String(query||'').trim().toLocaleLowerCase().split(/\s+/).every(word=>text.includes(word));}
function matchesForum(selected,forum){return !selected||(selected===UNKNOWN_FORUM?!normalizeForum(forum):normalizeForum(forum)===selected);}
/** @template {{forum?:string}} T @param {T[]} items @returns {{key:string,name:string,label:string,items:T[]}[]} */
function groupByForum(items){const groups=new Map();for(const item of items){const name=normalizeForum(item.forum),key=name||UNKNOWN_FORUM;if(!groups.has(key))groups.set(key,{key,name,label:forumLabel(name),items:[]});groups.get(key).items.push(item);}return [...groups.values()].sort((a,b)=>a.key===UNKNOWN_FORUM?1:b.key===UNKNOWN_FORUM?-1:a.name.localeCompare(b.name,'zh-CN'));}
function matchesJobStatus(filter,status){return filter==='all'||(filter==='pending'&&['queued','paused'].includes(status))||(filter==='running'&&status==='running')||(filter==='saved'&&['completed','partial'].includes(status))||(filter==='issues'&&['failed','partial','cancelled'].includes(status));}
module.exports={UNKNOWN_FORUM,normalizeForum,forumLabel,forumFor,matchesSearch,matchesForum,groupByForum,matchesJobStatus};
