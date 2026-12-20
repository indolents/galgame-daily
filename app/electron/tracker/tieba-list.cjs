// Read-only FrsPage protobuf subset. Field numbers follow aiotieba's
// FrsPageReqIdl / FrsPageResIdl / ThreadInfo definitions (MIT).
const VERSION='12.64.1.1';
function varint(n){n=BigInt(n);const bytes=[];do{let b=Number(n&127n);n>>=7n;if(n)b|=128;bytes.push(b);}while(n);return Buffer.from(bytes);}
function number(field,value){return value?Buffer.concat([varint(field*8),varint(value)]):Buffer.alloc(0);}
function bytes(field,value){const b=Buffer.isBuffer(value)?value:Buffer.from(value);return Buffer.concat([varint(field*8+2),varint(b.length),b]);}
function request(page=1,count=30,version=VERSION){
  const common=Buffer.concat([number(1,2),bytes(2,version)]);
  return bytes(1,Buffer.concat([bytes(1,'galgame'),number(2,count),number(3,count+5),number(15,page===1?0:page),bytes(39,common),number(47,1)]));
}
function fields(input){
  const b=Buffer.from(input),out=new Map();let i=0;
  function read(){let n=0n,shift=0n;for(let j=0;j<10;j++){if(i>=b.length)throw new Error('贴吧列表数据不完整');const x=b[i++];n|=BigInt(x&127)<<shift;if(!(x&128))return n;shift+=7n;}throw new Error('贴吧列表字段异常');}
  while(i<b.length){const tag=Number(read()),key=tag>>>3,wire=tag&7;if(!key)throw new Error('贴吧列表不是有效的 protobuf');let value;
    if(wire===0)value=read();
    else if(wire===2){const size=Number(read());if(size<0||i+size>b.length)throw new Error('贴吧列表字段长度异常');value=b.subarray(i,i+size);i+=size;}
    else if(wire===1){i+=8;value=null;}else if(wire===5){i+=4;value=null;}else throw new Error('贴吧列表数据格式已变化');
    if(i>b.length)throw new Error('贴吧列表字段越界');if(!out.has(key))out.set(key,[]);out.get(key).push(value);
  }return out;
}
const first=(f,n)=>f.get(n)?.[0];
const num=(f,n)=>Number(first(f,n)||0);
const str=(f,n)=>{const v=first(f,n);return Buffer.isBuffer(v)?v.toString('utf8'):'';};
function parse(body){
  const root=fields(body),err=fields(first(root,1)||Buffer.alloc(0));
  if(num(err,1))throw new Error(`贴吧列表读取失败（${num(err,1)}）：${str(err,2)}`);
  if(!first(root,2))throw new Error('贴吧列表没有返回数据，未推进扫描进度');
  const data=fields(first(root,2)),forum=fields(first(data,2)||Buffer.alloc(0)),page=fields(first(data,4)||Buffer.alloc(0));
  const forumName=str(forum,2);if(forumName.toLowerCase()!=='galgame')throw new Error('返回的贴吧不是 galgame，已停止扫描');
  const posts=(data.get(7)||[]).map(value=>{const f=fields(value);return {id:String(first(f,1)||''),title:str(f,3),createdAt:num(f,45)*1000,lastReplyAt:num(f,7)*1000,isTop:!!num(f,9),replies:num(f,4),forum:'galgame'};});
  for(const p of posts)if(!/^\d+$/.test(p.id)||!p.title||!p.createdAt)throw new Error('贴吧主题字段不完整，未推进扫描进度');
  return {posts,hasMore:!!num(page,6),page:num(page,3),forum:forumName};
}
async function readList(fetcher,page,signal){
  const boundary='-*_r1999',payload=request(page);
  const body=Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="data"; filename="file"\r\n\r\n`),payload,Buffer.from(`\r\n--${boundary}--\r\n`)]);
  const response=await fetcher('https://tiebac.baidu.com/c/f/frs/page?cmd=301001',{
    // The forum list is public. Omit account cookies so personalization cannot
    // insert account-specific rows into the creation-time feed. Post reading
    // still uses the app's authenticated Tieba Session.
    method:'POST',body,credentials:'omit',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000),
    headers:{'Content-Type':`multipart/form-data; boundary=${boundary}`,'x_bd_data_type':'protobuf','User-Agent':'MonsterToolbox/0.2.0'},
  });
  if(!response.ok)throw new Error(`贴吧列表请求失败（HTTP ${response.status}）`);
  const buffer=Buffer.from(await response.arrayBuffer());if(buffer.length>12*1024*1024)throw new Error('贴吧列表响应过大');return parse(buffer);
}
module.exports={request,parse,readList,fields,number,bytes};
