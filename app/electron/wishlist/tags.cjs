const names=require('./vndb-tags.zh-CN.json');
function normalizeTags(raw){
 const seen=new Set();
 return (Array.isArray(raw)?raw:[]).flatMap(tag=>{
  if(!tag||!/^g\d+$/.test(tag.id)||typeof tag.name!=='string'||seen.has(tag.id))return [];
  seen.add(tag.id);
  const translated=Object.hasOwn(names,tag.id);
  return [{id:tag.id,name:translated?names[tag.id]:tag.name,nameEn:tag.name,translated,
   rating:typeof tag.rating==='number'&&Number.isFinite(tag.rating)&&tag.rating>0&&tag.rating<=3?tag.rating:null,
   spoiler:[0,1,2].includes(tag.spoiler)?tag.spoiler:null,lie:tag.lie===true,
   category:['cont','ero','tech'].includes(tag.category)?tag.category:''}];
 }).sort((a,b)=>(b.rating??-1)-(a.rating??-1)||Number(a.id.slice(1))-Number(b.id.slice(1)));
}
const previewTags=tags=>tags.filter(t=>t.spoiler===0&&!t.lie).slice(0,10).map(t=>t.name);
module.exports={normalizeTags,previewTags};
