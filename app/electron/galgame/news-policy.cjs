const {validDay,normal}=require('./sources.cjs');
const NEWS_ROLES=new Set(['new_work','background','old_work','other']);
const RELEASE_KINDS=new Set(['original','sequel','fandisc','remake','collection','edition']);
function newsEvidence(item,doc){
 const evidence=item.newWorkEvidence||'';
 return {role:item.newsRole||'',kind:item.releaseKind||'',evidence,verifiedEvidence:normal(evidence).length>=8&&normal(doc?.body||'').includes(normal(evidence))};
}
function newsDecision(game,since){
 if(!validDay(since))return null;
 const result=(status,reason)=>({status,reason,since});
 const evidence=game.newsWork;
 if(evidence?.role==='background'||evidence?.role==='old_work')return result('excluded','文章中仅作前作、合集内含旧作或回顾背景提及');
 const date=validDay(game.vndb?.released)?game.vndb.released:game.releaseDate;
 if(validDay(date)&&date<since)return result('excluded',`作品已于 ${date} 发售，早于新作收录起点 ${since}`);
 if(evidence?.role==='other')return result('excluded','不是独立的新作公布或新发售作品');
 if(validDay(date))return result('included','发售日期符合新作收录范围');
 if(evidence?.role==='new_work'&&evidence.verifiedEvidence)return result('included','原文有可核对的新作公布或发售证据，日期暂未明确');
 if((game.events||[]).length&&game.events.every(e=>['other','merchandise'].includes(e.type)))return result('excluded','只有旧作评测、活动或背景介绍，未确认新作消息');
 return result('unverified','缺少有效发售日期或可核对的新作证据，暂不进入新作列表');
}
module.exports={NEWS_ROLES,RELEASE_KINDS,newsEvidence,newsDecision};
