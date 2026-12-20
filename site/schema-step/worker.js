importScripts('./vendor/sql-wasm.js');
const engine=import('./engine.mjs');
const sqlite=initSqlJs({locateFile:()=>new URL('./vendor/sql-wasm.wasm',self.location.href).href});
self.onmessage=async event=>{
  try { const [SQL,model]=await Promise.all([sqlite,engine]); self.postMessage({ok:true,result:model.runRehearsal(SQL,event.data)}); }
  catch(error) {self.postMessage({ok:false,error:String(error?.message||error).slice(0,500)});}
};
