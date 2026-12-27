/* Backup, restore, spreadsheet export, installing, and app updates. */
{
const $=id=>document.getElementById(id),A=self.holdover,store=self.localStore;
const DATE=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const numOr=(v,d)=>v!=null&&v!==''&&isFinite(Number(v))?Number(v):d;
const text=(v,n)=>String(v??'').slice(0,n);

function download(name,body,type){
  const a=document.createElement('a'),u=URL.createObjectURL(new Blob([body],{type}));
  a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);
}

/* ---------- backup ---------- */
$('bkSave').onclick=async()=>{
  try{
    const out={app:'holdover-watch',format:1,savedAt:Date.now()};
    for(const c of['entries','wages'])out[c]=(await store.readAll(c)).map(d=>({...d.data(),id:d.id}));
    out.settings=(await store.readAll('settings')).find(d=>d.id==='main')?.data()||{};
    download('holdover-watch-backup-'+A.today()+'.json',JSON.stringify(out,null,1),'application/json');
    await store.doc('meta/backup').set({at:out.savedAt});
    $('bkMsg').textContent='Backup file made with '+out.entries.length+' entries. Look for it in your Downloads.';
  }catch(e){$('bkMsg').textContent='Could not make the backup: '+(e?.message||e)}
};

/* ---------- restore ---------- */
// Only known fields with sensible values are accepted from a file.
function clean(raw){
  if(!raw||raw.app!=='holdover-watch'||!Array.isArray(raw.entries)||!Array.isArray(raw.wages))throw new Error('this is not a Holdover Watch backup file');
  if(raw.format!==1)throw new Error('this backup came from a newer version of the app. Update the app first');
  let skipped=0;const okId=x=>typeof x==='string'&&/^[\w!.-]{1,100}$/.test(x);
  const keep=(list,f)=>list.flatMap(x=>{const r=x&&okId(x.id)?f(x):null;if(!r)skipped++;return r?[r]:[]});
  const entries=keep(raw.entries,x=>{
    const hours=numOr(x.hours,0);if(!DATE.test(x.date)||!(hours>0&&hours<=1000))return null;
    const base={id:x.id,date:x.date,hours,note:text(x.note,200),createdAt:numOr(x.createdAt,0),updatedAt:numOr(x.updatedAt,0)};
    if(x.kind==='compUsed')return{...base,kind:'compUsed'};
    const mult=numOr(x.mult,1.5);if(!(mult>=1&&mult<=5))return null;
    return{...base,kind:'ot',mult,pay:x.pay==='comp'?'comp':'paid',category:text(x.category,40)};
  });
  const wages=keep(raw.wages,x=>{
    const rate=numOr(x.rate,0);if(!DATE.test(x.effective)||!(rate>0))return null;
    const pct=numOr(x.pct,null),base=numOr(x.base,null);
    return{id:x.id,effective:x.effective,rate,pct:base==null?null:pct,base:pct==null?null:base,updatedAt:numOr(x.updatedAt,0)};
  });
  const s=raw.settings||{},settings={};
  for(const k of['baseHours','periods','lag','extraHours','extraRate','goal','compCap','updatedAt']){const v=numOr(s[k],null);if(v!=null&&v>=0&&(k!=='periods'||(v>=1&&v<=366)))settings[k]=v}
  for(const k of['periodStart','payday','otCutoff','otPayday'])if(DATE.test(s[k]))settings[k]=s[k];
  for(const k of['compCapOn','extraPaid'])if(k in s)settings[k]=!!s[k];
  return{entries,wages,settings,skipped,savedAt:numOr(raw.savedAt,0)};
}
let pending=null;
$('bkFile').onchange=async ev=>{
  const f=ev.target.files[0];ev.target.value='';pending=null;$('bkConfirm').hidden=true;if(!f)return;
  try{
    pending=clean(JSON.parse(await f.text()));
    $('bkWhat').textContent='Entries in this file: '+pending.entries.length+'. Wage rows: '+pending.wages.length+(pending.savedAt?'. Saved '+new Date(pending.savedAt).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'}):'')+'.'+(pending.skipped?' '+pending.skipped+' damaged rows will be left out.':'');
    $('bkConfirm').hidden=false;$('bkMsg').textContent='';
  }catch(e){$('bkMsg').textContent='Could not read that file: '+(e instanceof SyntaxError?'it is not a Holdover Watch backup file':e?.message||e)+'.'}
};
$('bkNo').onclick=()=>{pending=null;$('bkConfirm').hidden=true};
$('bkYes').onclick=async()=>{
  if(!pending)return;const p=pending;pending=null;$('bkConfirm').hidden=true;
  try{
    const ops=[];let added=0,updated=0,same=0;
    const have=new Map((await store.readAll('entries')).map(d=>[d.id,d.data()]));
    for(const x of p.entries){const h=have.get(x.id);if(!h)added++;else if((x.updatedAt||0)>(h.updatedAt||0))updated++;else{same++;continue}ops.push({col:'entries',id:x.id,data:x})}
    // one wage per effective date: the most recently edited one is kept
    const hw=(await store.readAll('wages')).map(d=>({...d.data(),id:d.id}));
    for(const x of p.wages){const clash=hw.filter(h=>h.id===x.id||h.effective===x.effective);
      if(clash.some(h=>(h.updatedAt||0)>=(x.updatedAt||0)))continue;
      clash.filter(h=>h.id!==x.id).forEach(h=>ops.push({col:'wages',id:h.id}));ops.push({col:'wages',id:x.id,data:x})}
    const hs=(await store.readAll('settings')).find(d=>d.id==='main')?.data();
    if(Object.keys(p.settings).length&&(!hs||(p.settings.updatedAt||0)>(hs.updatedAt||0)))ops.push({col:'settings',id:'main',data:p.settings});
    // the file itself is a backup, so the reminder counts from when it was saved
    const last=(await store.readAll('meta')).find(d=>d.id==='backup')?.data().at||0;
    if(p.savedAt>last&&p.savedAt<=Date.now())ops.push({col:'meta',id:'backup',data:{at:p.savedAt}});
    await store.write(ops);keepSafe();
    $('bkMsg').textContent='Done. '+added+(added===1?' entry':' entries')+' added, '+updated+' updated, '+same+' already here.';
  }catch(e){$('bkMsg').textContent='Nothing was changed. Could not load the file: '+(e?.message||e)}
};

/* ---------- spreadsheet export ---------- */
$('csvSave').onclick=async()=>{
  // a leading = + - @ in a note would run as a formula in Excel, so it is quoted
  const cell=v=>{let s=String(v??'');if(typeof v==='string'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
  const rows=[['Date worked','Type','Hours','Multiplier','Hourly rate','OT pay','Comp hours','Payday','Category','Note']];
  (await store.readAll('entries')).map(d=>d.data()).sort((a,b)=>a.date<b.date?-1:1).forEach(e=>{const c=A.calc(e),used=e.kind==='compUsed',comp=e.pay==='comp';
    rows.push([e.date,used?'Comp used':comp?'Comp earned':'Paid OT',e.hours,used?'':e.mult,c.rate??'',c.amt??'',c.bank??'',used||comp?'':A.paidOn(e.date),e.category||'',e.note||''])});
  download('holdover-watch-'+A.today()+'.csv','\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv');
};

/* ---------- keeping data safe ---------- */
async function keepSafe(){try{if(navigator.storage?.persist&&!await navigator.storage.persisted())await navigator.storage.persist()}catch{}}
document.addEventListener('submit',keepSafe);
store.collection('meta').onSnapshot(s=>{
  const at=s.docs.find(d=>d.id==='backup')?.data().at;
  $('bkLast').textContent=at?'Last backup: '+new Date(at).toLocaleDateString('en-US',{dateStyle:'medium'})+'.':'No backup made on this device yet.';
},()=>{});

/* ---------- install ---------- */
const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
const iOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
let ask=null;
$('howInstall').hidden=!!installed;
if(iOS&&!installed){$('install').hidden=false;$('instTxt').textContent='To install: tap the Share button, then “Add to Home Screen”. Do this before adding entries, because the installed app keeps its own separate data.';$('instBtn').hidden=true}
addEventListener('beforeinstallprompt',e=>{e.preventDefault();ask=e;$('install').hidden=false});
$('instBtn').onclick=async()=>{if(!ask)return;ask.prompt();await ask.userChoice;ask=null;$('install').hidden=true};
addEventListener('appinstalled',()=>{$('install').hidden=true;$('howInstall').hidden=true;keepSafe()});

/* ---------- offline use and updates ---------- */
if('serviceWorker' in navigator){
  let waiting=null,asked=false;
  const offer=w=>{waiting=w;$('update').hidden=false};
  navigator.serviceWorker.register('sw.js').then(r=>{
    if(r.waiting&&navigator.serviceWorker.controller)offer(r.waiting);
    r.addEventListener('updatefound',()=>{const w=r.installing;w.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)offer(w)})});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)r.update().catch(()=>{})});
  }).catch(()=>{});
  $('updBtn').onclick=()=>{asked=true;waiting?.postMessage('update')};
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(asked)location.reload()});
}
}
