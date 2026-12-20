const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const {Readable}=require('node:stream');
const types={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.gif':'image/gif','.webp':'image/webp','.avif':'image/avif','.bmp':'image/bmp','.mp4':'video/mp4','.webm':'video/webm'};
async function localFileResponse(file,request){
  const stat=await fsp.stat(file);if(!stat.isFile())return new Response('Not found',{status:404});
  const headers={'Content-Type':types[path.extname(file).toLowerCase()]||'application/octet-stream','Content-Length':String(stat.size),'Accept-Ranges':'bytes','Cache-Control':'private, max-age=31536000','Access-Control-Allow-Origin':'*'};
  let start=0,end=stat.size-1,status=200;
  const range=request.headers?.get('range');if(range){const match=range.match(/^bytes=(\d*)-(\d*)$/);if(!match)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${stat.size}`}});if(match[1]){start=Number(match[1]);if(match[2])end=Math.min(Number(match[2]),end);}else if(match[2])start=Math.max(0,stat.size-Number(match[2]));if(start>end||start>=stat.size)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${stat.size}`}});status=206;headers['Content-Range']=`bytes ${start}-${end}/${stat.size}`;headers['Content-Length']=String(end-start+1);}
  if(request.method==='HEAD'||stat.size===0)return new Response(null,{status,headers});
  return new Response(Readable.toWeb(fs.createReadStream(file,{start,end})),{status,headers});
}
module.exports={localFileResponse};
