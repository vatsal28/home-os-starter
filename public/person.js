/* A person's page: water, supplements, walks, habits, this week, and their settings. It opens
   from their name on Today (HomeRoutine.open). Every tap on Today and here goes through
   deliver(). A tap is the confirmation: there is no second question, and nothing is ever
   read from silence. When the answer to a tap is lost, the same request can be sent again,
   so it can't count twice. The kitchen screen gets counts and never a name. */
(() => {
'use strict';
const HH=window.Household,week=window.RoutineWeek,HR=window.HabitRules;
const shownTiles=()=>HH.tiles;
const own=()=>{const p=localStorage.getItem('home-routine-person');return HH.has(p)?p:'a';};
let person=own();
let config, views={}, weeks={}, busy=false, statusMessage='', uncertain=null, stale=false;
// `privateView` holds names and directions. It exists only while the page is open, and
// never on the kitchen screen.
let sheet=null, opener=null, privateView=null, sheetCooldown=0, sheetLoadFailed=false;
const sheetOpen=()=>!!sheet&&sheet.open;
// After a sheet tap finishes, taps are ignored briefly (as on the board) so a
// human double tap can't record twice, however fast the server answers.
const SHEET_COOLDOWN_MS=800;
// Disclosure is view state only: each person's complete current-day water log
// stays reachable, including after an Undo or the periodic overview refresh.
const waterLogsOpen={};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(text,action,extra='')=>`<button type="button" class="routine-button" data-action="${action}" ${busy?'disabled':''} ${extra}>${esc(text)}</button>`;
const num=n=>HH.num(n);
const dayName=day=>HH.day(day,{day:'numeric',month:'long'});
// The kitchen screen never opens a private view: names must not appear there.
let KIOSK=false;try{KIOSK=localStorage.getItem('home-kiosk')==='1';}catch{}
const source=KIOSK?'kitchen':'phone';
async function api(path,body,method='POST'){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const r=await fetch('/api/routine/'+path,{method:body?method:'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:controller.signal});
 let data;try{data=await r.json();}catch{throw Object.assign(new Error('Connection or sign-in unavailable. Refresh Home OS and try again.'),{uncertain:!!body});}
 if(!r.ok)throw Object.assign(new Error(data.error||`Request failed (${r.status})`),{status:r.status});return data;
 }finally{clearTimeout(timer);}
}
// Focus goes back to whatever opened the dialog (often a control in the sheet).
function modal(title,content){const back=document.activeElement;const d=document.createElement('dialog');d.className='routine-dialog';d.innerHTML=`<h2>${esc(title)}</h2>${content}`;document.body.append(d);const close=d.close.bind(d);d.close=(value)=>{close(value);d.remove();};d.addEventListener('close',()=>{d.remove();if(back&&back.isConnected)back.focus?.();});d.showModal();return d;}
function note(text){statusMessage=text;const el=document.getElementById('routine-status');if(el)el.textContent=text;}
// The board (board.js) listens for this to refresh its own projection.
function announce(detail){try{window.dispatchEvent(new CustomEvent('home-routine:changed',{detail}));}catch{}}

/* ---------- pending / uncertain delivery ---------- */
// The pending record lives in sessionStorage so update.js refuses to reload
// over it, and so a closed tab still surfaces the unresolved request on return.
function readPending(){try{const raw=sessionStorage.getItem('routine-pending');return raw?JSON.parse(raw):null;}catch{return null;}}
function writePending(record){try{if(record)sessionStorage.setItem('routine-pending',JSON.stringify(record));else sessionStorage.removeItem('routine-pending');}catch{/* private mode: the in-page record still gates further taps */}}
function validPending(record){return !!record&&!!record.payload&&HH.has(record.payload.person)&&typeof record.payload.id==='string';}

/* ---------- data ---------- */
async function refresh(){
 config=await api('config?view=shared');
 views[person]=await api('today?person='+person+'&view=shared');
 if(!sheetOpen())return;
 weeks[person]=await loadWeek(person,views[person].day);
 if(!KIOSK)privateView=await api('today?person='+person);
}
async function loadWeek(p,today){
 try{
  const days=week.weekDays(today);
  const summary=await api(`summary?person=${p}&from=${days[0]}&to=${days[6]}&view=shared`);
  return {cells:week.weekCells(summary,{today}),summary,today};
 }catch(err){return {error:err.message||'unavailable'};}
}
async function load(){const was=stale;try{await refresh();stale=false;}catch(err){stale=true;render();throw err;}render();if(was)announce({});}

/* ---------- one-tap delivery ---------- */
function submit(p,fields,label,undo=false){
 if(busy||uncertain||stale)return Promise.resolve({status:'blocked'});
 return deliver({payload:{id:crypto.randomUUID(),person:p,source,...fields},undo,label});
}
// Every tap goes through here, so a lost answer is always handled the same way.
async function deliver(record){
 if(busy)return {status:'blocked'};
 busy=true;uncertain=null;note(`Saving ${record.label}…`);render();announce({busy:true});
 writePending(record);
 let outcome,ret;
 try{
  const result=await api(record.undo?'events/undo':'events',record.payload);
  writePending(null);
  outcome=result.noop||result.deduped?`Already recorded. ${record.label} was not added again.`:`${record.label} saved.`;
  ret={status:result.noop||result.deduped?'noop':'saved',result,message:outcome};
 }catch(err){
  if(err.status&&err.status<500){
   // A refused write changed nothing. Reload and let the person decide again.
   writePending(null);
   outcome=err.status===409
    ?`Not saved. ${record.label} changed on another device, or a new day began. Nothing was overwritten, and the card below is refreshed, so check it before tapping again.`
    :`Not saved: ${err.message}`;
   ret={status:'refused',code:err.status,message:outcome};
  }else{
   // Outcome unknown. Keep the same request ID and wait for a deliberate retry:
   // never auto-retry, and never replay it later on its own.
   uncertain=record;busy=false;note('');render();announce({uncertain:true});return {status:'uncertain'};
  }
 }
 try{await refresh();stale=false;}catch{stale=true;busy=false;note(`${outcome} The overview could not refresh; refresh Home OS before logging anything else.`);render();announce({stale:true});return ret;}
 busy=false;note(outcome);render();announce({});return ret;
}
function uncertainPanel(){
 if(!uncertain)return '';
 return `<div class="routine-uncertain" role="alert"><p><strong>Not confirmed: ${esc(uncertain.label)}</strong></p><p class="routine-small">Home OS could not tell whether this saved. Retrying sends the same request, so it cannot become a second record. Do not log it again anywhere else.</p><div class="routine-actions">${button('Retry this same check-in','retry-pending')}${button('Refresh and check what was recorded','drop-pending')}</div></div>`;
}

/* ---------- weekly strip ---------- */
function ring(cell,kind,label){
 const state=cell.state;
 const pct=state==='complete'?100:state==='partial'?Math.max(6,Math.round((cell.fraction||0)*100)):0;
 const glyph=state==='complete'?'✓':'';
 return `<span class="routine-ring-wrap is-${kind} is-${state}" title="${esc(label)}"><svg class="routine-ring" viewBox="0 0 36 36" aria-hidden="true" focusable="false"><circle class="routine-ring-track" cx="18" cy="18" r="15.9155"/>${pct?`<circle class="routine-ring-value" cx="18" cy="18" r="15.9155" stroke-dasharray="${pct} 100" transform="rotate(-90 18 18)"/>`:''}</svg><span class="routine-ring-glyph" aria-hidden="true">${glyph}</span></span>`;
}
function waterText(cell){
 if(cell.state==='future')return 'future day';
 if(cell.state==='not_applicable')return 'no water goal set';
 if(cell.state==='complete')return `water ${num(cell.totalMl)} of ${num(cell.goalMl)} ml, goal reached`;
 if(cell.state==='empty')return `water not logged, goal ${num(cell.goalMl)} ml`;
 return `water ${num(cell.totalMl)} of ${num(cell.goalMl)} ml, ${Math.round(cell.fraction*100)} percent`;
}
function supplementText(cell){
 if(cell.state==='future')return 'future day';
 if(cell.state==='not_applicable')return 'no supplements';
 if(cell.state==='complete')return `all ${cell.applicable} supplement${cell.applicable===1?'':'s'} taken`;
 if(cell.state==='empty')return `none of ${cell.applicable} supplements taken`;
 return `${cell.taken} of ${cell.applicable} supplements taken`;
}
function walkText(cell){return cell.state==='future'?'future day':cell.state==='not_applicable'?'no walks':`${cell.done} of ${cell.total} walks`;}
// The rings of the week: what the home follows, and only when there is something to measure.
const RINGS=[['water','water',waterText],['supplement','supplements',supplementText],['walks','walks',walkText]];
const ringsOf=cells=>RINGS.filter(([tile,key])=>shownTiles()[tile]&&(cells||[]).some(c=>!c.isFuture&&c[key].state!=='not_applicable'));
function weekStrip(p){
 const data=weeks[p];
 if(!data)return '';
 if(data.error)return `<section class="routine-panel routine-week"><h3>This week</h3><p class="routine-small">This week can't load right now. Today's taps above are not affected.</p><div class="routine-actions">${button('Try again','reload-week')}</div></section>`;
 const rings=ringsOf(data.cells);if(!rings.length)return '';
 return `<section class="routine-panel routine-week"><div class="routine-tile-title"><span class="routine-tile-icon is-week" aria-hidden="true"><i class="fa-solid fa-chart-simple"></i></span><h3>This week</h3></div><ol class="routine-week-days">${data.cells.map(cell=>`<li class="routine-week-day${cell.isToday?' is-today':''}${cell.isFuture?' is-future':''}"${cell.isToday?' aria-current="date"':''}><button type="button" class="routine-week-open" data-action="day-detail" data-day="${cell.day}" ${busy?'disabled':''} aria-label="${esc(`${cell.longLabel} ${dayName(cell.day)}${cell.isToday?', today':''}: ${rings.map(([,key,text])=>text(cell[key])).join('; ')}`)}"><span class="routine-week-label" aria-hidden="true">${cell.label}<b>${cell.dayOfMonth}</b></span><span class="routine-week-rings" aria-hidden="true">${rings.map(([tile,key,text])=>ring(cell[key],tile,text(cell[key]))).join('')}</span></button></li>`).join('')}</ol></section>`;
}
function dayDetail(p,day){
 const data=weeks[p];if(!data||data.error)return;
 const cell=data.cells.find(c=>c.day===day);if(!cell)return;
 const lines=ringsOf(data.cells).map(([,key,text])=>{const line=text(cell[key]);return `<li>${esc(line[0].toUpperCase()+line.slice(1))}</li>`;}).join('');
 const d=modal(HH.day(day,{weekday:'long',day:'numeric',month:'long'}),`<p class="routine-small">What ${esc(HH.name(p))} logged, next to today's goals.${cell.isFuture?' This day has not come yet.':''}</p><ul class="routine-detail">${lines}</ul><div class="routine-actions"><button type="button" class="routine-button" data-action="close-detail">Close</button></div>`);
 d.onclick=e=>{if(e.target.closest('[data-action=close-detail]'))d.close();};
}

/* ---------- daily panels ---------- */
const habitPlace='under To do, after the to-dos';
let customOpen=false;
const timeOf=iso=>{try{return new Date(iso).toLocaleTimeString('en-GB',{timeZone:HH.tz,hour:'2-digit',minute:'2-digit'});}catch{return '';}};
// Latest entries in the open, older ones behind a disclosure, every one with Undo.
const WATER_SHOWN=3;
function waterPanel(p){
 const c=config.people[p],w=views[p].water,goal=c.waterTargetMl,total=w.totalMl||0;
 const pct=goal?Math.min(100,Math.round(total/goal*100)):0;
 const totalLine=goal?`${num(total)} of ${num(goal)} ml`:`${num(total)} ml today`;
 const presets=[...new Set(c.waterPresetsMl||[])].sort((a,b)=>a-b).map(n=>button(`+ ${num(n)} ml`,'water',`data-amount="${n}"`)).join('');
 const form=`<form class="routine-custom" data-form="water-custom" novalidate><label for="routine-water-ml">Other amount (ml)</label><div class="routine-custom-row"><input id="routine-water-ml" name="ml" type="number" min="1" max="5000" step="1" inputmode="numeric" enterkeyhint="done" ${busy?'disabled':''}><button type="submit" class="routine-button" ${busy?'disabled':''}>Log</button></div></form>`;
 const custom=`<details class="routine-more"${customOpen?' open':''}><summary>Another amount</summary>${form}</details>`;
 const events=(w.events||[]).slice().reverse();
 const eventRow=e=>{const t=timeOf(e.at);return `<li class="routine-row"><span>${t?`<span class="routine-time">${esc(t)}</span> `:''}${esc(num(e.amountMl))} ml</span>${button('Undo','undo',`data-event="${esc(e.id)}" aria-label="Undo ${esc(e.amountMl)} ml${t?` logged at ${esc(t)}`:''}"`)}</li>`;};
 const latest=events.length?`<ul class="routine-log-list" aria-label="Latest water entries">${events.slice(0,WATER_SHOWN).map(eventRow).join('')}</ul>`:'';
 const older=events.length>WATER_SHOWN?`<details class="routine-water-logs" ${waterLogsOpen[p]?'open':''}><summary>Earlier today (${events.length-WATER_SHOWN})</summary><ul class="routine-log-list">${events.slice(WATER_SHOWN).map(eventRow).join('')}</ul></details>`:'';
 return `<section class="routine-panel routine-tile routine-water"><div class="routine-tile-title"><span class="routine-tile-icon" aria-hidden="true"><i class="fa-solid fa-droplet"></i></span><h3>Water</h3><span class="routine-tile-summary">${esc(totalLine)}</span></div><div class="routine-water-body"><div class="routine-progress" style="--routine-progress:${pct}" role="img" aria-label="${goal?'Water progress':'Water logged'}: ${esc(totalLine)}"><span aria-hidden="true"><i class="fa-solid fa-droplet"></i></span></div><div class="routine-actions routine-presets">${presets}</div></div>${custom}<div class="routine-water-footer">${latest}${older}</div></section>`;
}
function supplementPanel(p){
 const v=privateView&&privateView.person===p?privateView:views[p],entries=v.supplements||[],taken=entries.filter(s=>s.status==='taken').length;
 if(!entries.length)return ''; // Settings adds one
 const icon='<span class="routine-tile-icon" aria-hidden="true"><i class="fa-solid fa-capsules"></i></span>';
 const rows=entries.map((s,i)=>{
  const name=KIOSK&&entries.length>1?`Supplement ${i+1}`:s.name,food=s.withFood===true?'with food':s.withFood===false?'without food':'';
  const meta=[s.time,food,s.status==='taken'?'Taken':'Not taken yet'].filter(Boolean).join(' · ');
  return `<div class="routine-entry"><div class="routine-entry-copy"><strong>${esc(name)}</strong>${s.dose?`<p>${esc(s.dose)}</p>`:''}${s.notes?`<p class="routine-small">${esc(s.notes)}</p>`:''}<p class="routine-small">${esc(meta)}</p></div><div class="routine-actions">${s.status!=='taken'?button('Taken','supplement',`data-supp="${esc(s.id)}" aria-label="Mark ${esc(name)} taken"`):button('Undo','undo',`data-event="${esc(s.eventId)}" data-supp="${esc(s.id)}" aria-label="Undo ${esc(name)}"`)}</div></div>`;}).join('');
 return `<section class="routine-panel routine-tile routine-supplements"><div class="routine-tile-title">${icon}<h3>Supplements</h3><span class="routine-tile-summary">${taken} of ${entries.length}</span></div>${rows}${window.SupplementReminder?.html(p)||''}</section>`;
}
function walkPanel(p){
 const walks=views[p].walks||[];if(!walks.length)return '';
 const icon='<span class="routine-tile-icon is-walk" aria-hidden="true"><i class="fa-solid fa-person-walking"></i></span>';
 return `<section class="routine-panel routine-tile routine-walks"><div class="routine-tile-title">${icon}<h3>Walks</h3><span class="routine-tile-summary">${walks.filter(w=>w.done).length} of ${walks.length}</span></div>${walks.map(w=>`<div class="routine-entry${w.done?' is-complete':''}"><div class="routine-entry-copy"><strong>After ${w.meal}</strong></div><div class="routine-actions">${w.done?button('Undo','undo',`data-event="${esc(w.eventId)}" data-walk="${w.meal}" aria-label="Undo the walk after ${w.meal}"`):button('Done','walk',`data-walk="${w.meal}" aria-label="Done: walk after ${w.meal}"`)}</div></div>`).join('')}</section>`;
}
// The person's own habits for today. The latest entry keeps its Undo here, long after the
// short one on Today.
function habitsPanel(p){
 const v=!KIOSK&&privateView&&privateView.person===p?privateView:views[p];
 const list=(v&&v.habits)||[];
 const icon='<span class="routine-tile-icon is-habit" aria-hidden="true"><i class="fa-solid fa-list-check"></i></span>';
 if(!list.length){
  if(KIOSK)return '';
  return `<section class="routine-panel routine-tile routine-habits"><div class="routine-tile-title">${icon}<h3>Habits</h3></div><p class="routine-small">Add a habit, like Stretch or Read 20 pages, and it shows ${habitPlace}.</p><div class="routine-actions">${button('Add a habit','habit-new')}</div></section>`;
 }
 const done=list.filter(h=>h.complete).length;
 const rows=list.map(h=>{
  const name=h.name, progress=HR?HR.progressText(h):'', last=(h.entries||[]).at(-1);
  const sched=h.schedule&&h.schedule.kind!=='daily'?HR.scheduleLabel(h.schedule):'';
  const meta=[h.kind==='check'&&h.target===1?(h.complete?'Done':''):progress,sched,h.archived?'Archived':'',!KIOSK&&h.private?'Private on the kitchen screen':''].filter(Boolean).join(' · ');
  const step=h.kind==='amount'&&HR?HR.stepText(h.step,h.unit):'';
  const log=h.archived?'':h.kind==='check'?(h.complete?'':button(h.target>1?'Done once':'Done','habit-log',`data-habit="${esc(h.id)}" aria-label="${esc(`Done: ${name}`)}"`)):`${button(`+ ${step}`,'habit-log',`data-habit="${esc(h.id)}" aria-label="${esc(`Add ${step} to ${name}`)}"`)}${button('Other amount','habit-other',`data-habit="${esc(h.id)}"`)}`;
  const undo=last?button('Undo','undo',`data-event="${esc(last.id)}" aria-label="${esc(`Undo the last ${name} entry`)}"`):'';
  return `<div class="routine-entry routine-habit${h.complete?' is-complete':''}"><div class="routine-entry-copy"><strong>${esc(name)}</strong>${meta?`<p class="routine-small">${esc(meta)}</p>`:''}</div><div class="routine-actions">${log}${undo}</div></div>`;
 }).join('');
 return `<section class="routine-panel routine-tile routine-habits"><div class="routine-tile-title">${icon}<h3>Habits</h3><span class="routine-tile-summary">${done} of ${list.length} done</span></div>${rows}</section>`;
}
// Not on the kitchen screen: settings, colours, and who comes first on this phone.
function sheetFoot(p){
 if(KIOSK)return '';

 return `<div class="routine-sheet-foot">${window.HomeBoard?.themeHtml?.()||''}${button('Water, supplements and habits','settings',`aria-label="Settings for ${esc(HH.name(p))}"`)}<a class="routine-button" href="/settings">Home settings</a>${!HH.two||own()===p?'':button(`Show ${HH.name(p)} first on this phone`,'set-own')}</div>`;
}
function lane(p){
 const v=views[p],c=config.people[p],tiles=shownTiles();if(!v||!c)return '';
 if(KIOSK&&!c.visible)return `<p class="routine-empty">${esc(HH.name(p))} keeps this off the kitchen screen.</p>`;
 return `<div class="routine-content routine-bento" data-person="${p}">${tiles.water?waterPanel(p):''}${tiles.supplement?supplementPanel(p):''}${tiles.walks?walkPanel(p):''}${habitsPanel(p)}${weekStrip(p)}${sheetFoot(p)}</div>`;
}
function render(){
 if(!sheetOpen())return;
 const root=sheet.querySelector('#routine-card');
 // Keep a typed custom amount across re-renders.
 const typed=root.querySelector('#routine-water-ml')?.value||'';
 const hadFocus=document.activeElement?.id==='routine-water-ml';
 if(sheetLoadFailed&&!uncertain&&!stale){root.innerHTML=`<div class="routine-load-error" role="alert"><p>These details couldn't load. Check the connection and try again.</p>${button('Try again','sheet-retry')}</div>`;return;}
 root.innerHTML=`${uncertainPanel()}${stale?`<div role="alert"><p>Refresh required before another check-in.</p>${button('Refresh overview','refresh-overview')}</div>`:''}${uncertain||stale||!config?'':lane(person)}<div id="routine-status" class="routine-status" role="status">${esc(statusMessage)}</div>`;
 const input=root.querySelector('#routine-water-ml');
 if(input&&typed){input.value=typed;if(hadFocus)input.focus();}
 const more=root.querySelector('.routine-more');
 if(more)more.addEventListener('toggle',()=>{if(more.isConnected)customOpen=more.open;});
 const waterLogs=root.querySelector('.routine-water-logs');
 if(waterLogs){const owner=person;waterLogs.addEventListener('toggle',()=>{if(waterLogs.isConnected)waterLogsOpen[owner]=waterLogs.open;});}
}
// One handler for the sheet; the content is re-rendered underneath it.
async function onSheetClick(e){
  if(e.target===sheet){closeSheet();return;} // the backdrop
  if(e.target.closest('[data-sheet=close]')){closeSheet();return;}
  const b=e.target.closest('[data-action]');if(!b||busy||b.disabled)return;
  const p=b.closest('[data-person]')?.dataset.person||person;const action=b.dataset.action;
  try{
   if(action==='refresh-overview'){try{await load();note('Overview refreshed.');}catch{note('Could not refresh. Check-ins remain paused.');}return;}
   // Opening failed before anything was shown: no write happened, so this is a
   // plain retry and doesn't pause the board the way `stale` does.
   if(action==='sheet-retry'){try{await refresh();sheetLoadFailed=false;}catch{sheetLoadFailed=true;}return render();}
   if(stale)return;
   if(action==='retry-pending')return await deliver(uncertain);
   if(action==='drop-pending'){uncertain=null;writePending(null);note('Nothing was retried. Check the records below before logging again.');try{await load();}catch{render();}return;}
   if(KIOSK&&(action==='settings'||action==='set-own'))return;
   if(action==='settings')return await settings();
   if(action==='set-own'){try{localStorage.setItem('home-routine-person',p);}catch{}note(`${HH.name(p)} now comes first on this phone.`);render();announce({});return;}
   if(uncertain)return;
   if(action==='reload-week'){weeks[p]=await loadWeek(p,views[p].day);return render();}
   if(action==='day-detail')return dayDetail(p,b.dataset.day);
   // Only new check-ins wait out the cooldown; Retry reuses its request ID.
   if(Date.now()<sheetCooldown)return;
   let out;
   if(action==='water')out=submit(p,{type:'water',amountMl:Number(b.dataset.amount)},`${b.dataset.amount} ml of water`);
   const v=!KIOSK&&privateView&&privateView.person===p?privateView:views[p];
   if(action==='habit-new'){if(KIOSK)return;return await settings({addHabit:true});}
   if(action==='habit-log'||action==='habit-other'){
    const h=(v.habits||[]).find(x=>x.id===b.dataset.habit);if(!h||h.archived)return;
    if(action==='habit-other')return habitOther(p,h,v.day);
    if(h.kind==='check')out=submit(p,{type:'habit',habitId:h.id,expectedDay:v.day},`${h.name} done`);
    else out=submit(p,{type:'habit',habitId:h.id,amount:h.step,expectedDay:v.day},`${HR?HR.stepText(h.step,h.unit):h.step} of ${h.name}`);
   }
   if(action==='supplement'){const s=v.supplements.find(x=>x.id===b.dataset.supp);if(s)out=submit(p,{type:'supplement',supplementId:s.id,status:'taken',expectedRevision:s.revision??null,expectedDay:v.day},`${s.name} taken`);}
   if(action==='walk'){const w=v.walks.find(x=>x.meal===b.dataset.walk);if(w)out=submit(p,{type:'walk',meal:w.meal,expectedRevision:w.revision??null,expectedDay:v.day},`Walk after ${w.meal}`);}
   if(action==='undo'){const s=b.dataset.supp?v.supplements.find(x=>x.id===b.dataset.supp):b.dataset.walk?v.walks.find(x=>x.meal===b.dataset.walk):null;out=submit(p,{undoes:b.dataset.event,...(s?{expectedRevision:s.revision??null,expectedDay:v.day}:{})},'undo',true);}
   if(out){await out;sheetCooldown=Date.now()+SHEET_COOLDOWN_MS;}
  }catch{note('That action could not start. Check your connection and try again.');}
}
async function onSheetSubmit(e){
 if(!e.target.matches('[data-form=water-custom]'))return;
 e.preventDefault();
 if(busy||uncertain||stale||Date.now()<sheetCooldown)return;
 const input=e.target.querySelector('input'),n=Number(input.value);
 if(!input.value||!Number.isInteger(n)||n<1||n>5000){note('Enter a whole number of ml, from 1 to 5,000.');input.focus();return;}
 const p=person;
 const out=await submit(p,{type:'water',amountMl:n},`${n} ml of water`);
 sheetCooldown=Date.now()+SHEET_COOLDOWN_MS;
 // Clear the draft once the server has an answer for it (saved or already recorded).
 if(out&&(out.status==='saved'||out.status==='noop')){const i=sheet?.querySelector('#routine-water-ml');if(i)i.value='';}
}
/* ---------- the sheet ---------- */
function ensureSheet(){
 if(sheet)return sheet;
 sheet=document.createElement('dialog');
 sheet.id='routine-sheet';sheet.className='routine-sheet';sheet.setAttribute('aria-labelledby','routine-sheet-title');
 sheet.innerHTML=`<div class="routine-sheet-inner"><div class="routine-sheet-head"><span class="routine-sheet-avatar" aria-hidden="true"></span><div class="routine-sheet-titles"><p class="today-eyebrow">Today</p><h2 id="routine-sheet-title"></h2></div><button type="button" class="routine-sheet-close" data-sheet="close" aria-label="Close details"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div><div id="routine-card" class="routine-card routine-sheet-body"></div></div>`;
 document.body.append(sheet);
 sheet.addEventListener('click',onSheetClick);
 sheet.addEventListener('submit',onSheetSubmit);
 // Esc: close through the same path, so private details leave the DOM.
 sheet.addEventListener('cancel',e=>{e.preventDefault();closeSheet();});
 // Any other close (none today) still clears the private content.
 sheet.addEventListener('close',()=>{if(sheet.querySelector('#routine-card').innerHTML)afterClose(true);});
 return sheet;
}
async function openSheet(p,from){
 if(!HH.has(p))return;
 const s=ensureSheet();
 if(s.open)return;
 opener=from||document.activeElement;
 person=p;privateView=null;statusMessage='';
 const name=HH.name(p);
 s.querySelector('#routine-sheet-title').textContent=name;
 const avatar=s.querySelector('.routine-sheet-avatar');avatar.textContent=HH.initial(p);avatar.className=`routine-sheet-avatar is-${p}`;
 s.querySelector('#routine-card').innerHTML='<p class="routine-small">Loading…</p>';
 s.showModal();
 s.querySelector('.routine-sheet-close').focus();
 sheetLoadFailed=false;window.SupplementReminder?.load();
 try{await refresh();if(stale){stale=false;announce({});}}catch{sheetLoadFailed=true;}
 render();
}
function closeSheet({restoreFocus=true}={}){
 if(!sheetOpen())return;
 sheet.close();
 afterClose(restoreFocus);
}
// Synchronous with close(): the `close` event fires a task later, and private
// details must not outlive their deliberate view even that long.
function afterClose(restoreFocus){
 sheet.querySelector('#routine-card').innerHTML='';
 privateView=null;statusMessage='';
 const o=opener,p=person;opener=null;
 if(!restoreFocus)return;
 // The board may have re-rendered meanwhile: fall back to this person's visible button.
 const target=o&&o.isConnected&&o.getClientRects().length?o:[...document.querySelectorAll(`#home-board [data-hb="details"][data-person="${p}"]`)].find(e=>e.getClientRects().length);
 target?.focus?.();
}
/* ---------- another amount ---------- */
function habitOther(p,h,day){
 const d=modal(`${h.name}: add an amount`,`<form data-form="habit-other" novalidate><label>Amount${h.unit?` (${esc(h.unit)})`:''}<input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required></label><p class="routine-small" role="status"></p><div class="routine-actions"><button type="submit" class="routine-button">Log</button><button type="button" class="routine-button" data-action="cancel">Cancel</button></div></form>`);
 d.onclick=e=>{if(e.target.closest('[data-action=cancel]'))d.close();};
 d.querySelector('form').onsubmit=e=>{e.preventDefault();const n=Number(e.target.amount.value);if(!HR||!HR.isAmount(n)){e.target.querySelector('[role=status]').textContent='Enter an amount above 0, with 2 decimals at most.';return;}d.close();submit(p,{type:'habit',habitId:h.id,amount:n,expectedDay:day},`${HR.stepText(n,h.unit)} of ${h.name}`);};
 d.querySelector('input').focus();
}
/* ---------- habits in the settings ---------- */
// Each habit change saves at once with its own compare-and-swap PUT, built from a
// fresh copy of the config with only this person's habit list changed, so it
// never carries unsaved edits from the rest of the Settings form. When nothing
// else changed meanwhile, the open Settings draft moves to the new version.
async function saveHabits(p,draft,mutate){
 const fresh=await api('config');
 const list=structuredClone(fresh.people[p].habits||[]);
 mutate(list);
 const people=structuredClone(fresh.people);people[p].habits=list;
 const saved=await api('config',{ifVersion:fresh.version,people},'PUT');
 // The list always shows what was saved; the rest of the draft keeps its version
 // check, so a draft older than this save still meets a 409 on Save settings.
 if(draft){if(draft.version===fresh.version)draft.version=saved.version;draft.people[p].habits=saved.people[p].habits;}
 return saved;
}
function habitMeta(h){
 const amount=h.kind==='check'?(h.target===1?'Once a day':`${h.target} times a day`):`${HR?HR.stepText(h.target,h.unit):h.target} a day, ${HR?HR.stepText(h.step,h.unit):h.step} a tap`;
 return [amount,HR?HR.scheduleLabel(h.schedule):'',h.private?'Private on the kitchen screen':''].filter(Boolean).join(' · ');
}
function habitListHtml(habits){
 const active=habits.filter(h=>!h.archived),archived=habits.filter(h=>h.archived);
 const row=(h,i)=>`<li class="routine-habit-row"><div class="routine-habit-copy"><strong>${h.private?'<i class="fa-solid fa-lock" aria-hidden="true"></i> ':''}${esc(h.name)}</strong><span class="routine-small">${esc(habitMeta(h))}</span></div><div class="routine-habit-tools">${button('','habit-up',`data-habit="${esc(h.id)}" aria-label="Move ${esc(h.name)} up" ${i===0?'disabled':''}`).replace('></button>','><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>')}${button('','habit-down',`data-habit="${esc(h.id)}" aria-label="Move ${esc(h.name)} down" ${i===active.length-1?'disabled':''}`).replace('></button>','><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></button>')}${button('Edit','habit-edit',`data-habit="${esc(h.id)}" aria-label="Edit ${esc(h.name)}"`)}</div></li>`;
 const list=active.length?`<ol class="routine-habit-list">${active.map(row).join('')}</ol>`:'<p class="routine-small">No habits yet.</p>';
 const arch=archived.length?`<details class="routine-habit-archived"><summary>Archived (${archived.length})</summary><ul class="routine-habit-list">${archived.map(h=>`<li class="routine-habit-row"><div class="routine-habit-copy"><strong>${esc(h.name)}</strong><span class="routine-small">${esc(habitMeta(h))}. Its history is kept.</span></div><div class="routine-habit-tools">${button('Restore','habit-restore',`data-habit="${esc(h.id)}" aria-label="Restore ${esc(h.name)}"`)}</div></li>`).join('')}</ul></details>`:'';
 return list+arch;
}
// The add/edit form, a dialog over Settings. Resolves when it closes.
function habitForm(p,draft,existing,onSaved){
 const h=existing||{name:'',kind:'check',target:1,unit:'',step:1,schedule:{kind:'daily'},private:false};
 const days=h.schedule.kind==='weekdays'?h.schedule.days:[];
 const W=HR?HR.WEEK_ORDER:[1,2,3,4,5,6,0],SHORT=HR?HR.WEEKDAY_SHORT:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],LONG=HR?HR.WEEKDAY_LONG:SHORT;
 const chip=(name,value,label,checked,type='radio',extra='')=>`<label class="routine-chip"><input type="${type}" name="${name}" value="${value}" ${checked?'checked':''} ${extra}><span>${label}</span></label>`;
 const who=HH.name(p);
 const d=modal(existing?`Edit habit · ${who}`:`Add habit · ${who}`,`<form class="routine-habit-form" novalidate>
  <label>Name<input name="name" type="text" maxlength="${HR?HR.MAX_NAME:60}" required autocomplete="off" value="${esc(h.name)}" placeholder="Stretch, Read, Walk"></label>
  <fieldset><legend>Kind</legend><div class="routine-chips">${chip('kind','check','Tick off',h.kind==='check','radio',existing?'disabled':'')}${chip('kind','amount','Amount',h.kind==='amount','radio',existing?'disabled':'')}</div>${existing?'<p class="routine-small">The kind can’t change once a habit exists. Archive it and add a new one instead.</p>':''}</fieldset>
  <div data-kind="check"><label>Times a day<input name="times" type="number" inputmode="numeric" min="1" max="${HR?HR.MAX_CHECK_TARGET:10}" step="1" value="${h.kind==='check'?h.target:1}"></label></div>
  <div data-kind="amount" class="routine-habit-amount"><label>Daily target<input name="target" type="number" inputmode="decimal" min="0.01" step="0.01" value="${h.kind==='amount'?h.target:''}" placeholder="20"></label><label>Unit<input name="unit" type="text" maxlength="${HR?HR.MAX_UNIT:12}" autocomplete="off" value="${esc(h.unit||'')}" placeholder="pages"></label><label>Each tap adds<input name="step" type="number" inputmode="decimal" min="0.01" step="0.01" value="${h.kind==='amount'?h.step:''}" placeholder="5"></label></div>
  <fieldset><legend>When</legend><div class="routine-chips">${chip('schedule','daily','Every day',h.schedule.kind==='daily')}${chip('schedule','weekdays','Chosen days',h.schedule.kind==='weekdays')}</div>
   <div class="routine-chips routine-days" data-days ${h.schedule.kind==='weekdays'?'':'hidden'}>${W.map(n=>chip('day',n,SHORT[n],days.includes(n),'checkbox',`aria-label="${LONG[n]}"`)).join('')}</div></fieldset>
  <label class="routine-check"><input name="private" type="checkbox" ${h.private?'checked':''}><span class="routine-check-mark" aria-hidden="true"><i class="fa-solid fa-check"></i></span><span>Private on the kitchen screen<span class="routine-small">The kitchen screen shows “Private habit” and the tick, never the name.</span></span></label>
  <p class="routine-form-error" role="alert"></p>
  <div class="routine-actions"><button type="submit" class="routine-button">${existing?'Save':'Add habit'}</button><button type="button" class="routine-button" data-action="cancel">Cancel</button></div>
  ${existing?'<button type="button" class="routine-button routine-archive" data-action="archive">Archive habit</button><p class="routine-small">Archiving takes it off Today and keeps its history. You can restore it.</p>':''}
 </form>`);
 d.classList.add('routine-habit-dialog');
 const f=d.querySelector('form'),err=d.querySelector('.routine-form-error');
 const kindNow=()=>existing?existing.kind:f.querySelector('input[name=kind]:checked')?.value||'check';
 const sync=()=>{const k=kindNow();f.querySelector('[data-kind=check]').hidden=k!=='check';f.querySelector('[data-kind=amount]').hidden=k!=='amount';f.querySelector('[data-days]').hidden=f.querySelector('input[name=schedule]:checked')?.value!=='weekdays';};
 f.addEventListener('change',sync);sync();
 const value=()=>{const k=kindNow(),sch=f.querySelector('input[name=schedule]:checked')?.value;
  const schedule=sch==='weekdays'?{kind:'weekdays',days:[...f.querySelectorAll('input[name=day]:checked')].map(i=>Number(i.value))}:{kind:'daily'};
  return k==='check'?{name:f.elements.name.value,kind:k,target:Number(f.elements.times.value),schedule,private:f.elements.private.checked}:{name:f.elements.name.value,kind:k,target:Number(f.elements.target.value),unit:f.elements.unit.value,step:Number(f.elements.step.value),schedule,private:f.elements.private.checked};};
 const run=async(mutate,done)=>{
  const btns=[...f.querySelectorAll('button')];btns.forEach(x=>x.disabled=true);err.textContent='';
  try{await saveHabits(p,draft,mutate);d.close();onSaved(done);}
  catch(e){err.textContent=e.status===409?'Settings changed on another device. Close and open Settings again, then retry.':(e.message||'Not saved. Try again.');btns.forEach(x=>x.disabled=false);}
 };
 d.onclick=e=>{const b=e.target.closest('[data-action]');if(!b)return;
  if(b.dataset.action==='cancel')d.close();
  if(b.dataset.action==='archive')run(list=>{const x=list.find(x=>x.id===existing.id);if(x)x.archived=true;},`${existing.name} archived. Restore it under Archived.`);};
 f.onsubmit=e=>{e.preventDefault();
  const v=value();const check=HR?HR.validateHabitInput(v):{ok:true,value:v};
  if(!check.ok){err.textContent=check.error;return;}
  if(existing)run(list=>{const x=list.find(x=>x.id===existing.id);if(x)Object.assign(x,check.value);},`${check.value.name} saved.`);
  else run(list=>{list.push({id:'h-'+crypto.randomUUID(),...check.value,archived:false});},`${check.value.name} added. It shows under To do.`);
 };
 f.elements.name.focus();
}
async function settings({addHabit=false}={}){
 if(KIOSK)return;
 const draft=await api('config'),c=draft.people[person];
 const label=(name,input)=>`<label>${esc(name)}${input}</label>`;
 const input=(name,value,type='text',extra='')=>`<input name="${name}" type="${type}" value="${esc(value??'')}" ${extra}>`;
 const check=(name,value)=>`<input name="${name}" type="checkbox" ${value?'checked':''}>`;
 const tiles=shownTiles();
 const d=modal(HH.two?`Settings · ${HH.name(person)}`:'Water, supplements and habits',`<form id="routine-settings"><section class="routine-habits-edit" aria-labelledby="routine-habits-edit-title"><h3 id="routine-habits-edit-title">Habits</h3><p class="routine-small">Habits show ${habitPlace}. Changes here save straight away.</p><div id="routine-habit-edit"></div><div class="routine-actions">${button('Add habit','habit-add')}</div><p class="routine-small" role="status" id="routine-habit-status"></p></section>${tiles.water?`<h3>Water</h3>${label('Glass and bottle sizes in ml, with commas between',input('presets',c.waterPresetsMl.join(', ')))}${label('Goal for a day in ml (empty for no goal)',input('target',c.waterTargetMl,'number','min="1" max="10000"'))}`:''}${tiles.walks?`<fieldset class="routine-walk-edit"><legend>Walks after</legend><div class="routine-chips">${HH.MEALS.map(m=>`<label class="routine-chip"><input name="walk" type="checkbox" value="${m}" ${c.walkAfter.includes(m)?'checked':''}><span>${m[0].toUpperCase()+m.slice(1)}</span></label>`).join('')}</div></fieldset>`:''}${tiles.supplement?`<h3>Supplements</h3><p class="routine-small">This is a log, not medical advice. The kitchen screen only ever says "Supplement".</p><div id="routine-supp-edit"></div>${button('Add supplement','add-supp')}`:''}<label class="routine-check"><input name="visible" type="checkbox" ${c.visible?'checked':''}><span class="routine-check-mark" aria-hidden="true"><i class="fa-solid fa-check"></i></span><span>Show my circles and habits on Today<span class="routine-small">This hides them from view. It is not a lock.</span></span></label><p class="routine-status" role="status"></p><div class="routine-actions"><button class="routine-button" type="submit">Save</button>${button('Cancel','cancel')}${button('Reload latest (discard this draft)','reload','hidden')}</div></form>`);
 const form=d.querySelector('form'),host=d.querySelector('#routine-supp-edit');
 function supplements(){if(!host)return;host.innerHTML=c.supplements.map((s,i)=>`<fieldset data-index="${i}"><legend>Supplement ${i+1}</legend>${label('Name',input('name',s.name,'text','required maxlength="120"'))}${label('Dose (optional)',input('dose',s.dose,'text','maxlength="500"'))}${label('Time (optional)',input('time',s.time,'time'))}${label('Food',`<select name="withFood"><option value="" ${s.withFood==null?'selected':''}>Doesn't matter</option><option value="true" ${s.withFood===true?'selected':''}>With food</option><option value="false" ${s.withFood===false?'selected':''}>Without food</option></select>`)}${label('Notes (optional)',`<textarea name="notes" maxlength="1000">${esc(s.notes)}</textarea>`)}${button('Remove','remove-supp',`data-index="${i}"`)}</fieldset>`).join('');}
 function readSupp(){host?.querySelectorAll('fieldset').forEach(f=>{const s=c.supplements[Number(f.dataset.index)];for(const key of ['name','dose','notes'])s[key]=f.elements[key].value.trim();s.time=f.elements.time.value||null;s.withFood=f.elements.withFood.value===''?null:f.elements.withFood.value==='true';});}
 supplements();
 const habitHost=d.querySelector('#routine-habit-edit'),habitStatus=d.querySelector('#routine-habit-status');
 const p=person;
 const drawHabits=()=>{habitHost.innerHTML=habitListHtml(c.habits||[]);};
 drawHabits();
 // After any habit save: redraw this list, refresh the sheet and the board.
 const habitSaved=msg=>{drawHabits();habitStatus.textContent=msg||'';load().catch(()=>{});announce({});};
 const moveHabit=(id,dir)=>list=>{const active=list.filter(h=>!h.archived);const i=active.findIndex(h=>h.id===id),j=i+dir;if(i<0||j<0||j>=active.length)return;const a=list.indexOf(active[i]),b=list.indexOf(active[j]);[list[a],list[b]]=[list[b],list[a]];};
 d.addEventListener('click',async e=>{const b=e.target.closest('[data-action^=habit-]');if(!b||b.disabled)return;const a=b.dataset.action,id=b.dataset.habit;
  if(a==='habit-add')return habitForm(p,draft,null,habitSaved);
  const h=(c.habits||[]).find(x=>x.id===id);if(!h)return;
  if(a==='habit-edit')return habitForm(p,draft,h,habitSaved);
  b.disabled=true;habitStatus.textContent='Saving…';
  try{
   if(a==='habit-up'||a==='habit-down'){await saveHabits(p,draft,moveHabit(id,a==='habit-up'?-1:1));habitSaved(`${h.name} moved.`);}
   if(a==='habit-restore'){await saveHabits(p,draft,list=>{const x=list.find(x=>x.id===id);if(x)x.archived=false;});habitSaved(`${h.name} restored.`);}
  }catch(err){b.disabled=false;habitStatus.textContent=err.status===409?'Settings changed on another device. Close and open Settings again, then retry.':`Not saved: ${err.message}`;}
 });
 if(addHabit)habitForm(p,draft,null,habitSaved);
 d.onclick=async e=>{const b=e.target.closest('[data-action]');if(!b)return;const a=b.dataset.action;if(a==='cancel')d.close();if(a==='reload'){d.close();try{await load();await settings();}catch{note('Could not reload settings.');}}if(a==='add-supp'){readSupp();c.supplements.push({id:'supp-'+crypto.randomUUID(),name:'',dose:'',time:null,notes:'',withFood:null});supplements();}if(a==='remove-supp'){readSupp();c.supplements.splice(Number(b.dataset.index),1);supplements();}};
 form.onsubmit=async e=>{e.preventDefault();if(!form.reportValidity())return;readSupp();const vals=form.elements;
 if(vals.presets){const presets=vals.presets.value.split(',').map(s=>Number(s.trim())).filter(n=>n>0);if(presets.some(n=>!Number.isInteger(n)||n>5000)||!presets.length||presets.length>6){d.querySelector('.routine-status').textContent='Use up to 6 whole numbers between 1 and 5000 ml.';return;}c.waterPresetsMl=[...new Set(presets)];c.waterTargetMl=vals.target.value?Number(vals.target.value):null;}
 if(shownTiles().walks)c.walkAfter=[...form.querySelectorAll('input[name=walk]:checked')].map(i=>i.value);
 c.visible=vals.visible.checked;
 const submitButton=form.querySelector('[type=submit]');submitButton.disabled=true;const msg=d.querySelector('.routine-status');msg.textContent='Saving settings…';
 try{await api('config',{ifVersion:draft.version,people:draft.people},'PUT');d.close();await load();announce({});note('Saved.');}catch(err){msg.textContent=err.status===409?'Settings changed elsewhere. Your draft is still here. Review it, then reload the latest settings before trying again.':`Settings not confirmed saved: ${err.message}`;if(err.status===409){d.querySelector('[data-action=reload]').hidden=false;}else submitButton.disabled=false;}
 };
}
async function init(){
 // Today logs through the same path as this page.
 window.HomeRoutine={
  log:(p,fields,label,undo=false)=>submit(p,fields,label,undo),
  state:()=>({busy,uncertain:uncertain?{label:uncertain.label}:null,stale}),
  retry:()=>uncertain?deliver(uncertain):Promise.resolve({status:'blocked'}),
  drop:async()=>{if(!uncertain)return;uncertain=null;writePending(null);note('Nothing was retried. Check the records before logging again.');try{await load();}catch{render();}announce({});},
  open:(p,from)=>openSheet(p,from),
  close:()=>closeSheet(),
  refresh:()=>load().catch(()=>{}),
  sheetOpen
 };
 // The kitchen screen going quiet closes the sheet (no focus return under the overlay).
 window.addEventListener('home-idle:change',e=>{const m=e.detail&&e.detail.mode;if(m==='day'||m==='night')closeSheet({restoreFocus:false});});
 try{
  await refresh();
  const pending=readPending();
  if(validPending(pending)){uncertain=pending;render();announce({uncertain:true});}
  else if(pending)writePending(null);
 }
 // Opening the sheet and the minute refresh both retry; the board keeps its own state.
 catch(err){console.error('Home OS routine failed to start:',err&&err.message);}
 setInterval(()=>{if(!busy&&!uncertain&&!document.querySelector('dialog[open]')&&document.visibilityState==='visible')load().catch(()=>note('Could not refresh. Display may be out of date.'));},60000);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
