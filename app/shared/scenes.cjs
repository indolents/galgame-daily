const { Solar } = require('lunar-javascript');

const scenes = [
  {id:'spring',name:'春日茶话会',kind:'season',image:'season-spring-tea-v1.png'},
  {id:'summer',name:'夏日泳池',kind:'season',image:'season-summer-pool-v1.png'},
  {id:'autumn',name:'秋日厨房',kind:'season',image:'season-autumn-kitchen-v1.png'},
  {id:'winter',name:'冬夜篝火',kind:'season',image:'season-winter-campfire-v1.png'},
  {id:'newyear',name:'春节 · 旗袍盛宴',kind:'festival',calendar:'lunar',month:1,day:1,before:3,after:7,priority:100,image:'festival-newyear-v1.png'},
  {id:'midautumn',name:'中秋 · 月下团圆',kind:'festival',calendar:'lunar',month:8,day:15,before:2,after:2,priority:80,image:'festival-midautumn-v1.png'},
  {id:'halloween',name:'万圣节 · 变装之夜',kind:'festival',calendar:'solar',month:10,day:31,before:3,after:1,priority:60,image:'festival-halloween-v1.png'},
  {id:'christmas',name:'圣诞 · 冬日礼物',kind:'festival',calendar:'solar',month:12,day:25,before:5,after:2,priority:65,image:'festival-christmas-v1.png'},
  {id:'qixi',name:'七夕 · 凤冠霞帔',kind:'festival',calendar:'lunar',month:7,day:7,before:2,after:1,priority:90,image:'festival-qixi-bridal-v1.png'},
  {id:'valentine',name:'情人节 · 白色誓约',kind:'festival',calendar:'solar',month:2,day:14,before:2,after:1,priority:85,image:'festival-valentine-bridal-v1.png'}
];

function occurs(scene,date) {
  if (!scene.calendar || !scene.month || !scene.day) return false;
  for(let offset=-Number(scene.after||0);offset<=Number(scene.before||0);offset++) {
    const target=new Date(date.getFullYear(),date.getMonth(),date.getDate()+offset,12);
    if(scene.calendar==='lunar') {
      const lunar=Solar.fromDate(target).getLunar();
      if(lunar.getMonth()===scene.month && lunar.getDay()===scene.day) return true;
    } else if(target.getMonth()+1===scene.month && target.getDate()===scene.day) return true;
  }
  return false;
}

function resolveScene(date=new Date(), settings={}, registry=scenes) {
  if(settings.scene && settings.scene!=='auto') {
    const manual=registry.find(s=>s.id===settings.scene); if(manual)return manual;
  }
  const events=registry.filter(s=>occurs(s,date)).sort((a,b)=>(b.priority||0)-(a.priority||0)||a.id.localeCompare(b.id));
  if(events.length)return events[0];
  const month=date.getMonth()+1;
  const id=month>=3&&month<=5?'spring':month>=6&&month<=8?'summer':month>=9&&month<=11?'autumn':'winter';
  return registry.find(s=>s.id===id)||registry[0];
}

function appearance(date,setting='auto') {return setting==='auto'?(date.getHours()<7||date.getHours()>=19?'dark':'light'):setting;}
module.exports={scenes,occurs,resolveScene,appearance};
