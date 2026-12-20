const cheerio=require('cheerio');
function textOnly(html){const $=cheerio.load(String(html||''));$('img,video,audio,script,style,.tieba-emoticon').remove();$('br').replaceWith('\n');$('p,div,blockquote,li').append('\n');const text=$.root().text().replace(/\r/g,'').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();const words=text.replace(/[0-9#*]\uFE0F?\u20E3/g,'').replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D]/gu,'');return /[\p{L}\p{N}]/u.test(words)?text:'';}
async function readContent(adapter,record,save,signal){
  record.reading||={nextPage:1,floors:[],pageCount:null,filtered:0};
  const reading=record.reading;
  if(reading.version!==2){reading.seen=reading.floors.map(f=>f.id);reading.filtered=reading.floors.filter(f=>!f.text).length;reading.floors=reading.floors.filter(f=>f.text);reading.useful=[];reading.waterFiltered=0;reading.version=2;if(reading.nextPage>1){reading.nextPage--;reading.revisit=true;}}
  const needed=50-reading.useful.length;
  while(reading.floors.length<needed&&(reading.pageCount===null||reading.nextPage<=reading.pageCount)){
    if(signal?.aborted)throw new Error('已暂停');
    const page=await adapter.post(record.id,reading.nextPage,signal);
    if(String(page.forum).replace(/吧$/,'').toLowerCase()!=='galgame')throw new Error('帖子不属于 galgame 吧，未作判断');
    if(page.warnings?.length)throw new Error('部分楼层读取不完整：'+page.warnings.join('；'));
    const known=new Set(reading.seen),added=[];
    for(const f of page.floors){if(!known.has(f.id)){known.add(f.id);added.push({id:f.id,number:f.number,isOp:f.isOp,text:textOnly(f.html)});}}
    if(!added.length&&!reading.revisit)throw new Error('帖子分页没有返回新楼层，保留进度等待重试');
    reading.revisit=false;
    reading.seen.push(...added.map(f=>f.id));
    reading.filtered+=added.filter(f=>!f.text).length;
    reading.floors.push(...added.filter(f=>f.text));
    reading.pageCount=page.pageCount;reading.nextPage++;await save();
  }
  const usable=reading.floors.slice(0,needed);
  if(usable.reduce((n,f)=>n+f.text.length,0)>200000)throw new Error('本批楼层文字过长，已保留，暂不提交 AI');
  await save();return usable;
}
module.exports={textOnly,readContent};
