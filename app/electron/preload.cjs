const {contextBridge,ipcRenderer}=require('electron');
const invoke=(name,...args)=>ipcRenderer.invoke('toolbox:'+name,...args).then(result=>{if(!result.ok)throw new Error(result.error);return result.value;});
contextBridge.exposeInMainWorld('toolbox',{
  state:()=>invoke('state'), command:(tool,action,payload)=>invoke('command',tool,action,payload),
  settings:value=>invoke('settings',value),readPost:id=>invoke('readPost',id),
  login:()=>invoke('login'),logout:()=>invoke('logout'),openExternal:url=>invoke('openExternal',url),
  openData:()=>invoke('openData'),importTheme:()=>invoke('importTheme'),exportPost:id=>invoke('exportPost',id),
  subscribe:listener=>{const callback=()=>listener();ipcRenderer.on('toolbox:changed',callback);return()=>ipcRenderer.removeListener('toolbox:changed',callback);}
});
