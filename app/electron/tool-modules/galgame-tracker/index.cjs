const path=require('node:path');
const {Tracker}=require('../../tracker/engine.cjs');
const {readList}=require('../../tracker/tieba-list.cjs');
const {TiebaBrowser}=require('../../tieba/browser.cjs');
module.exports={apiVersion:1,async activate(registry,context){
  const {store,adapter,emit}=context;
  const browser=new TiebaBrowser({session:adapter.session,parent:context.getMainWindow,visible:!process.argv.includes('--tracker-smoke')});
  context.registerService?.(browser);context.tiebaBrowser=browser;
  const tracker=new Tracker({root:path.join(store.root,'tools/galgame-tracker'),adapter,emit,list:async(page,signal)=>{await adapter.throttle(signal);return readList((url,options)=>adapter.session.fetch(url,options),page,signal);}});
  await tracker.init();context.registerService?.(tracker);context.tracker=tracker;emit({tracker:tracker.view()});
  registry.register({manifest:{id:'galgame-tracker',name:'Galgame 追更',version:'1.0.0',icon:'library',description:'补扫新主题、DSH 筛选与简短推荐',pages:[{id:'recommendations',name:'值得看的帖子',icon:'library'},{id:'tracking',name:'补扫与进度',icon:'download'},{id:'tracker-settings',name:'追更设置',icon:'settings'}]},commands:{
    state:()=>tracker.view(),configure:p=>tracker.configure(p),connection:()=>tracker.connection(),
    openPost:p=>{const post=tracker.data.recommendations[p?.id];if(!post||post.deletedAt)throw new Error('这条推荐已不存在');return browser.openPost(p.id);},
    markRead:p=>tracker.recommendationAction(p?.id,'read'),deleteRecommendation:p=>tracker.recommendationAction(p?.id,'delete'),
    start:p=>{if(p?.from!==undefined&&(!Number.isFinite(p.from)||p.from>=Date.now()||p.from<0))throw new Error('无效的起始时间');return tracker.start({from:p?.from,scanOnly:!!p?.scanOnly});},
    continue:()=>tracker.start({processOnly:true,retry:true}),pause:()=>tracker.pause(),
    retryUncertain:async p=>{if(p?.confirmed!==true)throw new Error('请确认上次调用可能已产生费用后再重试');const result=await tracker.retryUncertain();tracker.start({processOnly:true,retry:true});return result;},
  }});
}};
