{
const $=id=>document.getElementById(id);
const CATS=['Holdover','Call-in','Court','Special detail','Training','Other'];
const HOURS=[0.5,1,2,3,4,8];
const usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
// hourly rates: always at least 2 decimals, up to 4
const usdRate=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:4});
const num=n=>(Math.round(n*100)/100).toLocaleString('en-US',{maximumFractionDigits:2});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const today=()=>ymd(new Date());
const daysAgo=n=>{const d=new Date();d.setDate(d.getDate()-n);return ymd(d)};
const parse=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const cents=x=>Math.round(x*100)/100;
const rate4=x=>Math.round(x*10000)/10000;
const uid=()=>(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2));

let db=null,lastBackup=null,entries=[],wages=[],settings={},ready={e:false,w:false},year=new Date().getFullYear();

/* ---------- calculations: always from raw entries ---------- */
const sortedWages=()=>[...wages].sort((a,b)=>a.effective<b.effective?-1:1);
function rateOn(date){let r=null;for(const w of sortedWages()){if(w.effective<=date)r=w;else break}return r}
function calc(e){
  const mult=Number(e.mult)||1.5,h=Number(e.hours)||0;
  if(e.kind==='compUsed')return{bank:-h,text:'−'+num(h)+' h comp time used'};
  if(e.pay==='comp')return{bank:h*mult,text:num(h)+' h × '+num(mult)+' = '+num(h*mult)+' h banked'};
  const w=rateOn(e.date);
  if(!w)return{amt:null,text:num(h)+' h × (no wage set for this date) × '+num(mult)};
  const amt=cents(h*w.rate*mult);
  return{amt,rate:w.rate,text:num(h)+' h × '+usdRate.format(w.rate)+' × '+num(mult)+' = '+usd.format(amt)};
}
/* ---------- gross pay ---------- */
const DAY=864e5;
const S=()=>({hours:num0(settings.baseHours,80),periods:num0(settings.periods,26),lag:num0(settings.lag,1),start:settings.periodStart||'',payday:settings.payday||'',otCut:settings.otCutoff||'',otPay:settings.otPayday||'',xh:num0(settings.extraHours,0),xr:num0(settings.extraRate,0),xpaid:!!settings.extraPaid,goal:num0(settings.goal,0)});
function num0(v,d){return v==null||v===''||!isFinite(Number(v))?d:Number(v)}
const plen=p=>p===26?14:p===52?7:Math.round(365/p);
const addD=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return ymd(d)};
const dayDiff=(a,b)=>Math.round((parse(b)-parse(a))/DAY);
// date the OT shows up on a check (approximate): end of the period it was worked in, plus 'lag' periods
// days from a period's last day to its payday
function offset(){const c=S();return c.payday&&c.start?dayDiff(c.start,c.payday)-(plen(c.periods)-1):0}
// payday that OT worked on 'date' lands on: payday of the period 'lag' periods later
function paidOn(date){const c=S();
  // OT cutoff cycle: OT worked up to a cutoff date is paid on the payday that follows it
  if(c.otCut&&c.otPay){const L=plen(c.periods),k=Math.ceil(dayDiff(c.otCut,date)/L);return addD(c.otCut,k*L+dayDiff(c.otCut,c.otPay))}
  if(!c.start)return date;const L=plen(c.periods),i=Math.floor(dayDiff(c.start,date)/L);return addD(c.start,i*L+L-1+c.lag*L+offset())}
// paydays falling in year y (or period end dates if no payday is set)
function periodEnds(y){const c=S();if(!c.start)return[];const L=plen(c.periods),o=offset(),out=[];let i=Math.floor(dayDiff(c.start,y+'-01-01')/L)-3;for(;;i++){const e=addD(c.start,i*L+L-1+o);if(+e.slice(0,4)<y)continue;if(+e.slice(0,4)>y)break;out.push(e)}return out}
function gross(y){
  const c=S(),t=today(),cy=new Date().getFullYear(),cur=y===cy,asOf=cur?t:y<cy?y+'-12-31':(y-1)+'-12-31',lines=[];
  const yStart=y+'-01-01',yEnd=y+'-12-31',dIn=dayDiff(yStart,yEnd)+1,dDone=Math.min(dIn,Math.max(0,dayDiff(yStart,asOf)+1));
  // base
  let baseYtd=0,baseFull=0,baseNote;
  const splits=[];
  if(c.start){const ends=periodEnds(y);let n=0;ends.forEach(e=>{const b=checkBase(e);baseFull+=b.amt;if(b.split)splits.push(b);if(e<=asOf){baseYtd+=b.amt;n++}});baseFull=cents(baseFull);baseYtd=cents(baseYtd);
    const w=rateOn(n?asOf:ends[0]||asOf);baseNote=n+' of '+ends.length+' '+(c.payday?'paydays':'pay periods')+' in '+y+' so far × '+num(c.hours)+' h at '+(w?usdRate.format(w.rate):'(no wage)')+(splits.length?' (one check split by day, see below)':'')+' = '+usd.format(baseYtd);}
  else{const w=rateOn(asOf)||rateOn(yEnd);const yr=w?c.hours*c.periods*w.rate:0;baseFull=cents(yr);baseYtd=cents(yr*dDone/dIn);
    baseNote=num(c.hours)+' h × '+num(c.periods)+' periods × '+(w?usdRate.format(w.rate):'(no wage)')+' = '+usd.format(yr)+' a year × '+dDone+'/'+dIn+' days so far = '+usd.format(baseYtd)+' (estimate until a pay period start date is set)';}
  // OT
  let otYtd=0,otH=0,otKnown=0,otLater=0;
  for(const e of entries){if(e.kind==='compUsed'||e.pay==='comp')continue;const pd=paidOn(e.date);if(+pd.slice(0,4)!==y)continue;const a=calc(e).amt||0;
    if(e.date>t){otLater+=a;continue}otKnown+=a;if(pd<=asOf){otYtd+=a;otH+=Number(e.hours)}}
  otYtd=cents(otYtd);otKnown=cents(otKnown);
  // window of work days whose OT is paid in year y
  let wS=addD(yStart,-70);while(+paidOn(wS).slice(0,4)<y)wS=addD(wS,1);
  let wE=addD(yEnd,-70);while(+paidOn(addD(wE,1)).slice(0,4)<=y&&wE<addD(yEnd,1))wE=addD(wE,1);
  const lastDay=t<wE?t:wE,wDone=Math.max(1,dayDiff(wS,lastDay)+1),wLeft=Math.max(0,dayDiff(t,wE));
  const future=y>cy,pace=future?0:otKnown/wDone,otProj=cents(otKnown+(future?otLater:Math.max(pace*wLeft,otLater)));
  const xr=c.xr||rateOn(yEnd)?.rate||0,extra=cents(c.xh*xr),xY=c.xpaid?extra:0;
  const po=compPayout(y),poY=po.date<=asOf?po.amt:0;
  const ytd=cents(baseYtd+otYtd+xY+poY),proj=cents(baseFull+otProj+extra+po.amt);
  lines.push('<b>Base pay to date:</b> '+esc(baseNote));
  splits.forEach(b=>lines.push('<span class="note">The '+esc(fmtDate(b.pd,true))+' check covers '+esc(fmtDate(b.from,true))+' to '+esc(fmtDate(b.to,true))+', when your rate changed, so it is split by day: '+b.parts.map(p=>p.days+(p.days===1?' day at ':' days at ')+usdRate.format(p.rate)).join(' + ')+' → '+num(c.hours)+' h × '+usdRate.format(b.avg)+' average = '+usd.format(b.amt)+'.</span>'));
  lines.push('<b>Paid OT to date:</b> '+num(otH)+' h = '+usd.format(otYtd)+(c.start?' (counted by the payday it lands on'+(c.otCut&&c.otPay?', using your OT cutoff dates)':', '+c.lag+' check'+(c.lag==1?'':'s')+' after the period worked)'):' (counted by date worked)'));
  lines.push('<b>Extra pay:</b> '+num(c.xh)+' h × '+usdRate.format(xr)+(c.xr?'':' (base rate)')+' = '+usd.format(extra)+(c.xpaid?' (included, already received)':' (in the projection only, not received yet)'));
  lines.push('<b>Comp time payout</b> on '+esc(fmtDate(po.date,true))+': '+num(po.bal)+' h banked × '+(po.rate?usdRate.format(po.rate):'(no wage)')+' = '+usd.format(po.amt)+(poY?' (paid)':' (in the projection until that check)'));
  lines.push('<b>Gross to date</b> = base '+usd.format(baseYtd)+' + OT '+usd.format(otYtd)+' + extra '+usd.format(xY)+' + comp payout '+usd.format(poY)+' = <b>'+usd.format(ytd)+'</b>');
  if(future)lines.push('<b>OT trend:</b> '+y+' hasn\'t started, so the projection is base pay plus any OT you have already logged for it.');else lines.push('<b>OT trend:</b> OT worked '+esc(fmtDate(wS,true))+' to '+esc(fmtDate(wE,true))+' is paid in '+y+'. Logged so far: '+usd.format(otKnown)+' over '+wDone+' days = '+usd.format(pace)+' a day'+(wLeft?' × '+wLeft+' days still to work = '+usd.format(pace*wLeft)+(otLater>pace*wLeft?'. Your scheduled OT ('+usd.format(otLater)+') is higher, so that is used instead':'')+'':'. No days left in that window, so no trend is added')+'.');
  lines.push('<b>Projected year end</b> = full-year base '+usd.format(baseFull)+' + OT '+usd.format(otProj)+' + extra '+usd.format(extra)+' + comp payout '+usd.format(po.amt)+' = <b>'+usd.format(proj)+'</b>');
  if(otKnown>otYtd)lines.push('<span class="note">'+usd.format(otKnown-otYtd)+' of OT you already worked is waiting for a later '+y+' check.</span>');
  if(otLater)lines.push('<span class="note">'+usd.format(otLater)+' of OT is dated after today and is not counted yet.</span>');
  return{ytd,proj,lines,goal:c.goal};
}
// base pay on one payday: the 14 days of its pay period, each day at the wage in effect that day
function checkBase(pd){const c=S(),L=plen(c.periods),to=addD(pd,-offset()),from=addD(to,-(L-1)),parts=[];let sum=0;
  for(let i=0;i<L;i++){const d=addD(from,i),w=rateOn(d),r=w?w.rate:0;sum+=r;const last=parts[parts.length-1];if(last&&last.rate===r)last.days++;else parts.push({rate:r,days:1})}
  const avg=sum/L;return{pd,from,to,parts,avg,split:parts.length>1,amt:cents(c.hours*avg)}}
function compPayout(y){const pds=periodEnds(y),date=pds.length?pds[pds.length-1]:y+'-12-31',w=rateOn(date),bal=Math.max(0,bank(y).bal);return{date,rate:w?.rate||0,amt:w?cents(bal*w.rate):0,bal}}
const capOn=()=>!!settings.compCapOn&&Number(settings.compCap)>0;
const payYear=d=>+paidOn(d).slice(0,4);
// comp bank for one pay year: comp does not roll over, it is paid out on the year's last check
function bank(y){y=y??new Date().getFullYear();let earned=0,used=0;for(const e of entries){if(payYear(e.date)!==y)continue;const c=calc(e);if(e.kind==='compUsed')used+=Number(e.hours)||0;else if(e.pay==='comp')earned+=c.bank}return{earned,used,bal:earned-used}}

/* ---------- rendering ---------- */
function render(){
  if(!(ready.e&&ready.w))return;
  const cy=new Date().getFullYear(),years=new Set([cy,cy+1]);entries.forEach(e=>{years.add(+e.date.slice(0,4));years.add(payYear(e.date))});wages.forEach(w=>years.add(+w.effective.slice(0,4)));
  const ys=[...years].sort((a,b)=>b-a),sel=$('yearSel');
  sel.innerHTML=ys.map(y=>'<option'+(y===year?' selected':'')+'>'+y+'</option>').join('');
  const inYear=entries.filter(e=>payYear(e.date)===year&&e.kind!=='compUsed');
  let paid=0,paidH=0,missing=0;
  inYear.forEach(e=>{if(e.pay!=='comp'){const c=calc(e);paidH+=Number(e.hours);if(c.amt==null)missing++;else paid+=c.amt}});
  $('sPaidAmt').textContent=usd.format(paid);$('sPaidLbl').textContent='OT logged for the '+year+' pay year'+(missing?' ('+missing+' missing a wage)':'');
  $('sPaidHrs').textContent=num(paidH);
  const g=gross(year);
  const cyr=new Date().getFullYear();$('gLbl').textContent='Gross pay '+year+(year===cyr?' to date':year>cyr?' so far (year not started)':'');$('gYtd').textContent=usd.format(g.ytd);
  $('gProj').textContent=usd.format(g.proj);
  $('gBar').style.width=g.goal?Math.min(100,g.ytd/g.goal*100)+'%':'0';$('gBar').parentNode.hidden=!g.goal;
  $('gGoal').textContent=g.goal?Math.round(g.ytd/g.goal*100)+'% of your '+usd.format(g.goal)+' goal':'';
  $('gProjSub').textContent=g.goal?(g.proj>=g.goal?'On pace to beat your goal by '+usd.format(g.proj-g.goal):'On pace to fall short of your goal by '+usd.format(g.goal-g.proj)):'Base + overtime at your current pace';
  $('gMath').innerHTML=g.lines.join('<br>');
  {const wr=rateOn(year+'-12-31'),w0=rateOn(year+'-01-01');$('bRateInfo').textContent='Base hourly rate for '+year+': '+(wr?usdRate.format(wr.rate)+(w0&&w0.rate!==wr.rate?' (was '+usdRate.format(w0.rate)+' at the start of the year)':''):'none set')+'. Change it under Base hourly wage above.';$('bXRate').placeholder=wr?'Same as base ('+usdRate.format(wr.rate)+')':''}
  if(document.activeElement?.closest('#fBase')==null){const c=S();$('bHours').value=c.hours;$('bPeriods').value=c.periods;$('bStart').value=c.start;$('bPayday').value=c.payday;$('bOtCut').value=c.otCut;$('bOtPay').value=c.otPay;$('bLag').value=c.lag;$('bXHours').value=c.xh;$('bXRate').value=c.xr||'';$('bXPaid').checked=c.xpaid;$('bGoal').value=c.goal||''}
  const b=bank(year);$('sBank').textContent=num(b.bal)+(capOn()?' / '+num(settings.compCap):'');
  $('sub').textContent=entries.length?entries.filter(e=>e.kind!=='compUsed').length+' overtime entries saved. Tap any entry to edit it.':'No entries yet. Tap “+ Add overtime” to log your first one.';
  if(!wages.length)showBanner('Add your base hourly wage under Pay settings so paid overtime can be priced.');else if(backupDue())showBanner('It has been a while since you saved a backup. Your entries are only on this device, so save one from the Backup tab.');else if(!$('banner').dataset.sticky)$('banner').hidden=true;

  // entries list grouped by month
  const rows=inYear.sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:(b.createdAt||0)-(a.createdAt||0));
  const groups={};rows.forEach(e=>(groups[e.date.slice(0,7)]??=[]).push(e));
  $('list').innerHTML=rows.length?Object.keys(groups).map(k=>{
    const g=groups[k];let $s=0,h=0,ch=0;g.forEach(e=>{const c=calc(e);if(e.pay==='comp')ch+=Number(e.hours);else{h+=Number(e.hours);$s+=c.amt||0}});
    const name=parse(k+'-01').toLocaleDateString('en-US',{month:'long',year:'numeric'});
    return '<div class="month"><h3><span>'+name+'</span><span>'+num(h)+' h paid · '+usd.format($s)+(ch?' · '+num(ch)+' h to comp':'')+'</span></h3>'+g.map(rowHtml).join('')+'</div>';
  }).join(''):'<p class="empty">No overtime logged for the '+year+' pay year yet.</p>';

  // comp
  const po=compPayout(year);
  $('bankCalc').innerHTML='<b>'+year+' pay year</b> (comp time doesn\'t roll over)<br>Earned <b>'+num(b.earned)+' h</b> − used <b>'+num(b.used)+' h</b> = balance <b>'+num(b.bal)+' h</b>'+(capOn()?'<br><span class="'+(b.bal>=settings.compCap?'err':'note')+'">Cap '+num(settings.compCap)+' h · '+(b.bal>=settings.compCap?'at or over the cap':num(settings.compCap-b.bal)+' h of room left (about '+num((settings.compCap-b.bal)/1.5)+' h worked at 1.5x)')+'</span>':'')+'<br>Year-end payout on '+esc(fmtDate(po.date,true))+': '+num(Math.max(0,b.bal))+' h × '+(po.rate?usdRate.format(po.rate):'(no wage)')+' = <b>'+usd.format(po.amt)+'</b>, added to gross pay';
  if(document.activeElement?.closest('#fCap')==null){$('capOn').checked=!!settings.compCapOn;$('capHrs').value=settings.compCap??''}
  const comp=entries.filter(e=>(e.pay==='comp'||e.kind==='compUsed')&&payYear(e.date)===year).sort((a,b)=>a.date<b.date?1:-1);
  $('compList').innerHTML=comp.length?'<div class="month">'+comp.map(rowHtml).join('')+'</div>':'<p class="empty">No comp time in this pay year.</p>';

  // wages
  const ws=sortedWages().reverse();
  $('wageRows').innerHTML=ws.length?ws.map(w=>'<tr><td>'+esc(fmtDate(w.effective,true))+'</td><td>'+usdRate.format(w.rate)+'</td><td>'+(w.pct!=null?esc(num(w.pct))+'% raise on '+usdRate.format(w.base):'Entered rate')+'</td><td class="n"><button class="btn" data-wage="'+esc(w.id)+'">Edit</button></td></tr>').join(''):'<tr><td colspan="4" class="empty">No wage entered yet.</td></tr>';
}
// remind after 30 days without a backup, counted from the first entry if there has never been one
function backupDue(){if(!entries.length||lastBackup===null)return false;const since=lastBackup||Math.min(...entries.map(e=>e.createdAt||Date.now()));return Date.now()-since>30*DAY}
function fmtDate(s,yr){return parse(s).toLocaleDateString('en-US',yr?{month:'short',day:'numeric',year:'numeric'}:{month:'short',day:'numeric'})}
function rowHtml(e){
  const c=calc(e),d=parse(e.date);
  const day='<span class="d">'+d.toLocaleDateString('en-US',{month:'short',day:'numeric'})+'<small>'+d.toLocaleDateString('en-US',{weekday:'short'})+'</small></span>';
  if(e.kind==='compUsed')return '<button class="entry" data-id="'+esc(e.id)+'">'+day+'<span class="what">Comp time off<span class="tag used">Used</span>'+(e.note?' · '+esc(e.note):'')+'</span><span class="amt">−'+num(e.hours)+' h</span><span class="calc">'+esc(c.text)+'</span></button>';
  const what=(e.category?esc(e.category):'Overtime')+(e.pay==='comp'?'<span class="tag comp">Comp</span>':'')+(e.note?' · '+esc(e.note):'');
  const amt=e.pay==='comp'?'+'+num(c.bank)+' h':(c.amt==null?'$ —':usd.format(c.amt));
  return '<button class="entry" data-id="'+esc(e.id)+'">'+day+'<span class="what">'+what+'</span><span class="amt">'+amt+'</span><span class="calc">'+esc(c.text)+'</span></button>';
}
function showBanner(t,sticky){const b=$('banner');b.textContent=t;b.hidden=false;if(sticky)b.dataset.sticky='1'}

/* ---------- tabs ---------- */
document.querySelectorAll('nav.tabs button').forEach(b=>b.addEventListener('click',()=>{
  document.querySelectorAll('nav.tabs button').forEach(x=>x.setAttribute('aria-selected',x===b));
  ['entries','comp','pay','backup'].forEach(t=>$('p-'+t).hidden=t!==b.dataset.tab);
}));
$('yearSel').addEventListener('change',e=>{year=+e.target.value;render()});

/* ---------- entry form ---------- */
let editing=null,pay='paid',cat='';
$('catChips').innerHTML=CATS.map(c=>'<button type="button" class="chip" aria-pressed="false" data-c="'+c+'">'+c+'</button>').join('');
$('hourChips').innerHTML=HOURS.map(h=>'<button type="button" class="chip" data-h="'+h+'">'+h+' h</button>').join('');
const setPay=p=>{pay=p;$('ePaid').setAttribute('aria-pressed',p==='paid');$('eComp').setAttribute('aria-pressed',p==='comp');ePreview()};
const setCat=c=>{cat=c;document.querySelectorAll('#catChips .chip').forEach(x=>x.setAttribute('aria-pressed',x.dataset.c===c))};
$('ePaid').onclick=()=>setPay('paid');$('eComp').onclick=()=>setPay('comp');
$('catChips').onclick=e=>{const c=e.target.closest('.chip');if(c)setCat(cat===c.dataset.c?'':c.dataset.c)};
$('hourChips').onclick=e=>{const c=e.target.closest('.chip');if(c){$('eHours').value=c.dataset.h;ePreview()}};
$('dateChips').onclick=e=>{const c=e.target.closest('.chip');if(c){$('eDate').value=daysAgo(+c.dataset.d);ePreview()}};
['eDate','eHours','eMult'].forEach(i=>$(i).addEventListener('input',ePreview));
function formEntry(){return{date:$('eDate').value,hours:parseFloat($('eHours').value),mult:parseFloat($('eMult').value)||1.5,pay,category:cat,note:$('eNote').value.trim(),kind:'ot'}}
function ePreview(){
  const f=formEntry();
  if(!f.date||!(f.hours>0)){$('eCalc').textContent='Enter the date and hours to see the math.';return}
  const c=calc(f);
  let capW='';
  if(f.pay==='comp'&&capOn()){const cur=bank(payYear(f.date)).bal-(editing&&editing.pay==='comp'?calc(editing).bank:0),after=cur+c.bank;if(after>settings.compCap)capW='<br><span class="err">This puts your bank at '+num(after)+' h, over your '+num(settings.compCap)+' h cap by '+num(after-settings.compCap)+' h. Consider taking it as Paid.</span>'}
  $('eCalc').innerHTML=f.pay==='comp'?'Banks <b>'+num(c.bank)+' h</b> comp time<br><span class="note">'+esc(c.text)+'. Not added to gross pay.</span>'+capW:(c.amt==null?'<span class="err">No base wage covers '+esc(fmtDate(f.date,true))+'. Add one under Pay settings; the entry will still save.</span>':'Pays <b>'+usd.format(c.amt)+'</b><br><span class="note">'+esc(c.text)+'</span>');
}
function openEntry(e){
  editing=e||null;$('eErr').textContent='';$('eConfirm').hidden=true;
  $('eTitle').textContent=e?'Edit overtime':'Add overtime';$('eDel').hidden=!e;
  $('eDate').value=e?e.date:today();$('eHours').value=e?e.hours:'';
  $('eNote').value=e?.note||'';$('eMult').value=e?.mult??1.5;$('eAdv').open=!!(e&&Number(e.mult)!==1.5);
  setCat(e?.category||'');setPay(e?.pay||'paid');
  $('dEntry').showModal();if(!e)setTimeout(()=>$('eHours').focus(),50);
}
$('fab').onclick=()=>openEntry();
$('eCancel').onclick=()=>$('dEntry').close();
$('fEntry').addEventListener('submit',async ev=>{
  ev.preventDefault();const f=formEntry();
  if(!f.date)return $('eErr').textContent='Pick the date you worked.';
  if(!(f.hours>0&&f.hours<=24))return $('eErr').textContent='Hours must be more than 0 and no more than 24.';
  if(!(f.mult>=1&&f.mult<=5))return $('eErr').textContent='Multiplier must be between 1 and 5.';
  const id=editing?.id||uid(),now=Date.now();
  const doc={...f,id,createdAt:editing?.createdAt||now,updatedAt:now};
  await save('entries/'+id,doc,'eErr',$('dEntry'));
});
$('eDel').onclick=()=>{$('eConfirm').hidden=false};
$('eNo').onclick=()=>{$('eConfirm').hidden=true};
$('eYes').onclick=()=>remove('entries/'+editing.id,'eErr',$('dEntry'));
function onListClick(ev){const b=ev.target.closest('.entry');if(!b)return;const e=entries.find(x=>x.id===b.dataset.id);if(!e)return;e.kind==='compUsed'?openUsed(e):openEntry(e)}
$('list').onclick=onListClick;$('compList').onclick=onListClick;

/* ---------- comp used ---------- */
let editingU=null;
function openUsed(e){editingU=e||null;$('uErr').textContent='';$('uTitle').textContent=e?'Edit comp time used':'Comp time used';$('uDel').hidden=!e;$('uDate').value=e?e.date:today();$('uHours').value=e?e.hours:'';$('uNote').value=e?.note||'';$('dUsed').showModal()}
$('useComp').onclick=()=>openUsed();$('uCancel').onclick=()=>$('dUsed').close();
$('fUsed').addEventListener('submit',async ev=>{
  ev.preventDefault();const h=parseFloat($('uHours').value),d=$('uDate').value;
  if(!d)return $('uErr').textContent='Pick the date.';
  if(!(h>0))return $('uErr').textContent='Enter the hours used.';
  const id=editingU?.id||uid(),now=Date.now();
  await save('entries/'+id,{id,kind:'compUsed',date:d,hours:h,note:$('uNote').value.trim(),createdAt:editingU?.createdAt||now,updatedAt:now},'uErr',$('dUsed'));
});
$('uDel').onclick=()=>{if($('uDel').dataset.arm){remove('entries/'+editingU.id,'uErr',$('dUsed'))}else{$('uDel').dataset.arm='1';$('uDel').textContent='Tap again to delete';setTimeout(()=>{delete $('uDel').dataset.arm;$('uDel').textContent='Delete'},4000)}};

/* ---------- wages ---------- */
let editingW=null,wMode='rate';
const setW=m=>{wMode=m;$('wByRate').setAttribute('aria-pressed',m==='rate');$('wByPct').setAttribute('aria-pressed',m==='pct');$('wRateL').hidden=m!=='rate';$('wPctL').hidden=m!=='pct';wPreview()};
$('wByRate').onclick=()=>setW('rate');$('wByPct').onclick=()=>setW('pct');
['wDate','wRate','wPct'].forEach(i=>$(i).addEventListener('input',wPreview));
function prevRate(date){let r=null;for(const w of sortedWages()){if(w.effective<date&&w.id!==editingW?.id)r=w;}return r}
function wForm(){
  const d=$('wDate').value;if(!d)return{err:'Pick the effective date.'};
  if(wMode==='rate'){const r=parseFloat($('wRate').value);if(!(r>0))return{err:'Enter the hourly rate.'};return{effective:d,rate:rate4(r),pct:null,base:null}}
  const p=parseFloat($('wPct').value),b=prevRate(d);
  if(!b)return{err:'A % raise needs an earlier hourly rate to start from. Add that first.'};
  if(isNaN(p))return{err:'Enter the raise %.'};
  return{effective:d,rate:rate4(b.rate*(1+p/100)),pct:p,base:b.rate};
}
function wPreview(){const f=wForm();$('wErr').textContent='';$('wCalc').innerHTML=f.err?'<span class="note">'+esc(f.err)+'</span>':(f.pct!=null?esc(usdRate.format(f.base))+' × (1 + '+esc(num(f.pct))+'%) = <b>'+usdRate.format(f.rate)+'/h</b>':'<b>'+usdRate.format(f.rate)+'/h</b> from '+esc(fmtDate(f.effective,true)))}
function openWage(w){editingW=w||null;$('wTitle').textContent=w?'Edit wage':'Add wage or raise';$('wDel').hidden=!w;$('wDate').value=w?.effective||'';$('wRate').value=w?.rate??'';$('wPct').value=w?.pct??'';setW(w?.pct!=null?'pct':'rate');$('dWage').showModal()}
$('addWage').onclick=()=>openWage();$('wCancel').onclick=()=>$('dWage').close();
$('wageRows').onclick=ev=>{const b=ev.target.closest('[data-wage]');if(b)openWage(wages.find(w=>w.id===b.dataset.wage))};
$('fWage').addEventListener('submit',async ev=>{ev.preventDefault();const f=wForm();if(f.err)return $('wErr').textContent=f.err;
  if(wages.some(w=>w.effective===f.effective&&w.id!==editingW?.id))return $('wErr').textContent='There is already a wage starting that day. Edit that one instead.';
  const id=editingW?.id||uid();await save('wages/'+id,{...f,id,updatedAt:Date.now()},'wErr',$('dWage'))});
$('wDel').onclick=()=>{if($('wDel').dataset.arm){remove('wages/'+editingW.id,'wErr',$('dWage'))}else{$('wDel').dataset.arm='1';$('wDel').textContent='Tap again to delete';setTimeout(()=>{delete $('wDel').dataset.arm;$('wDel').textContent='Delete'},4000)}};

/* ---------- comp cap ---------- */
$('fCap').addEventListener('submit',async ev=>{ev.preventDefault();const on=$('capOn').checked,h=parseFloat($('capHrs').value);
  if(on&&!(h>0))return $('capMsg').textContent='Enter the cap in hours.';
  if(!db)return $('capMsg').textContent='Saving is not available right now.';
  try{await db.doc('settings/main').set({...settings,compCapOn:on,compCap:h>0?h:null,updatedAt:Date.now()});$('capMsg').textContent='Saved.';$('capHrs').blur()}catch(e){$('capMsg').textContent='Could not save: '+(e?.message||e)}});

$('fBase').addEventListener('submit',async ev=>{ev.preventDefault();
  const v=i=>parseFloat($(i).value),n={baseHours:v('bHours'),periods:v('bPeriods'),lag:v('bLag'),extraHours:v('bXHours')||0,extraRate:v('bXRate')||0,goal:v('bGoal')||0,periodStart:$('bStart').value||'',payday:$('bPayday').value||'',otCutoff:$('bOtCut').value||'',otPayday:$('bOtPay').value||'',extraPaid:$('bXPaid').checked};
  if(!(n.baseHours>=0)||!(n.periods>=1)||!(n.lag>=0))return $('bMsg').textContent='Fill in hours, pay periods and checks later.';
  if(!db)return $('bMsg').textContent='Saving is not available right now.';
  try{await db.doc('settings/main').set({...settings,...n,updatedAt:Date.now()});$('bMsg').textContent='Saved.';document.activeElement?.blur()}catch(e){$('bMsg').textContent='Could not save: '+(e?.message||e)}});

/* ---------- storage ---------- */
let busy=false;
async function save(path,data,errId,dlg){
  if(!db)return $(errId).textContent='Saving is not available in this browser.';
  if(busy)return;busy=true;
  try{await db.doc(path).set(data);dlg.close()}catch(e){$(errId).textContent='Could not save: '+(e?.message||e)}finally{busy=false}
}
async function remove(path,errId,dlg){
  if(!db)return;try{await db.doc(path).delete();dlg.close()}catch(e){$(errId).textContent='Could not delete: '+(e?.message||e)}
}
const docsOf=s=>s.docs.map(d=>({...d.data(),id:d.id}));
const failed=e=>showBanner('This browser is not letting the app save on this device ('+(e?.message||e)+'). Private browsing windows often block it.',true);
localStore.open.then(()=>{
  db=localStore;
  db.collection('meta').onSnapshot(s=>{lastBackup=s.docs.find(d=>d.id==='backup')?.data().at||0;render()},failed);
  db.collection('entries').onSnapshot(s=>{entries=docsOf(s).filter(e=>e.date&&e.hours!=null);ready.e=true;render()},failed);
  db.collection('settings').onSnapshot(s=>{settings=s.docs.find(x=>x.id==='main')?.data()||{};render()},failed);
  db.collection('wages').onSnapshot(s=>{wages=docsOf(s).filter(w=>w.effective&&w.rate>0);ready.w=true;render()},failed);
}).catch(e=>{ready.e=ready.w=true;render();failed(e)});
// an installed app can stay open for days, so refresh the date-based totals when it comes back
document.addEventListener('visibilitychange',()=>{if(!document.hidden)render()});
self.holdover={calc,paidOn,today};
}
