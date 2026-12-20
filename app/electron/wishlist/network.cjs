// VNDB queries and cover downloads are public, read-only requests. If the
// Chromium connection drops, try the same endpoint once with Node's transport.
// Do not retry HTTP denials/rate limits, cancelled requests, or model calls.
const VNDB_HOSTS=new Set(['api.vndb.org','t.vndb.org','s.vndb.org']);
function publicFetcher(primary,fallback=globalThis.fetch){
 return async(url,options={})=>{
  try{return await primary(url,options);}catch(error){
   let host;try{host=new URL(url).hostname;}catch{throw error;}
   const transportFailure=/ERR_CONNECTION_(?:CLOSED|RESET|ABORTED)|ERR_HTTP2_PROTOCOL_ERROR|ECONNRESET|fetch failed/i.test(String(error.message||error));
   if(options.signal?.aborted||!VNDB_HOSTS.has(host)||!transportFailure||primary===fallback)throw error;
   try{return await fallback(url,{...options,credentials:'omit'});}catch(second){
    if(options.signal?.aborted)throw second;
    throw new Error('VNDB 连接失败，已尝试两种网络连接方式：'+second.message);
   }
  }
 };
}
module.exports={publicFetcher};
