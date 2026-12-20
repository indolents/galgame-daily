// Discovery is based on local RJ history, never the product release date or DSH.
function initializeDiscovery(data){
 data.dlsiteDiscovery||={sequence:0,current:null,pending:null};
 const state=data.dlsiteDiscovery,rows=Object.values(data.records).filter(r=>r.source==='dlsite');
 state.sequence=Math.max(state.sequence||0,...rows.map(r=>Number.isSafeInteger(r.discoveryOrder)?r.discoveryOrder:0));
 // Stable sorting retains the saved insertion order for equal legacy timestamps.
 for(const row of rows.sort((a,b)=>(a.firstSeenAt||0)-(b.firstSeenAt||0)))if(!Number.isSafeInteger(row.discoveryOrder)||row.discoveryOrder<1)row.discoveryOrder=++state.sequence;
 return state;
}
function discoveryState(record,state){
 if(record.discoveryScanId&&record.discoveryScanId===state?.pending?.id)return 'pending';
 return record.discoveryScanId&&record.discoveryScanId===state?.current?.id?'new':'old';
}
module.exports={initializeDiscovery,discoveryState};
