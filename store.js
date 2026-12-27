/* On-device storage. Everything is kept in this browser's IndexedDB; nothing is sent anywhere. */
{
const NAME='holdover-watch',STORES=['entries','wages','settings','meta'];
const listeners={};
const channel='BroadcastChannel' in self?new BroadcastChannel(NAME):null;
const open=new Promise((res,rej)=>{
  if(!self.indexedDB)return rej(new Error('this browser has no on-device storage'));
  const r=indexedDB.open(NAME,1);
  r.onupgradeneeded=()=>STORES.forEach(s=>r.result.createObjectStore(s));
  r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);
});
async function readAll(col){
  const d=await open;
  return new Promise((res,rej)=>{const s=d.transaction(col).objectStore(col),k=s.getAllKeys(),v=s.getAll();
    v.onerror=()=>rej(v.error);v.onsuccess=()=>res(v.result.map((x,i)=>({id:k.result[i],data:()=>x})))});
}
// ops: [{col,id,data}] to save, [{col,id}] to delete. All of them happen, or none do.
async function write(ops){
  const d=await open,cols=[...new Set(ops.map(o=>o.col))];if(!cols.length)return;
  await new Promise((res,rej)=>{const t=d.transaction(cols,'readwrite');
    t.oncomplete=res;t.onerror=t.onabort=()=>rej(t.error||new Error('storage is full or blocked'));
    ops.forEach(o=>{const s=t.objectStore(o.col);o.data===undefined?s.delete(o.id):s.put(o.data,o.id)})});
  await Promise.all(cols.map(emit));channel?.postMessage(cols);
}
async function emit(col){const l=listeners[col];if(!l?.length)return;const docs=await readAll(col);l.forEach(f=>f({docs}))}
if(channel)channel.onmessage=e=>e.data.forEach(emit);
self.localStore={
  open,readAll,write,
  doc(path){const[col,id]=path.split('/');return{set:data=>write([{col,id,data}]),delete:()=>write([{col,id}])}},
  collection(col){return{onSnapshot(f,err){(listeners[col]??=[]).push(f);readAll(col).then(docs=>f({docs}),err)}}}
};
}
