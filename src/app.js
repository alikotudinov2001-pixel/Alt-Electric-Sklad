'use strict';
/* =====================================================================
   Склад · учёт концертного оборудования
   Два режима хранения:
   - local: данные в localStorage этого браузера (файл открыт без настроек Firebase);
   - cloud: общая база Firebase Firestore для всех сотрудников, вход по email/паролю.
   Все изменения данных проходят через commit(): локально — сразу,
   в облаке — транзакцией, которая перечитывает свежие данные и заново
   проверяет остатки, поэтому два сотрудника не могут выдать одно и то же.
   ===================================================================== */

const original=[
['32ые кабеля','32-й кабель','50 м',6,'шт'],['32ые кабеля','32-й кабель','30 м',54,'шт'],['32ые кабеля','32-й кабель','15 м',90,'шт'],['32ые кабеля','32-й кабель','10 м',21,'шт'],['32ые кабеля','32-й кабель','5 м',18,'шт'],
['Щиты','Щит 400А №1','12×32А · 6×63А · 1×125А',1,'шт'],['Щиты','Щит 400А №2','11×32А · 3×63А · 1×125А',1,'шт'],['Щиты','Щит 400А №3','11×32А · 3×63А · 1×125А',1,'шт'],['Щиты','Щит 400А №4','6×32А · 6×16А · 3×63А · 2×125А',1,'шт'],['Щиты','Щит 125А','',4,'шт'],['Щиты','Щит 63А','',8,'шт'],['Щиты','Щит 63А видео','',2,'шт'],['Щиты','Рыжик видео','',2,'шт'],['Щиты','Раздаточный щит 125А','описание добавится',1,'шт'],
['Водные кабеля','Сопля 95 · комплект','25 м · метраж можно уточнить',4,'компл'],['Водные кабеля','Перемычка 95 · комплект','25 м · метраж можно уточнить',4,'компл'],['Водные кабеля','Сопля 95 · комплект','50 м · старые фишки',1,'компл'],['Водные кабеля','Сопля 35','17 м',1,'шт'],['Водные кабеля','Сопля 25','18 м',1,'шт'],['Водные кабеля','Кабель 25','20 м',1,'шт'],['Водные кабеля','Кабель 25','40 м',1,'шт'],['Водные кабеля','Кабель 25','50 м',1,'шт'],['Водные кабеля','Кабель 35','50 м',1,'шт'],['Водные кабеля','Кабель 35','46 м',1,'шт'],['Водные кабеля','Кабель 35','35 м',1,'шт'],['Водные кабеля','Кабель 16','метраж уточняется',7,'шт'],['Водные кабеля','Кабель 10','50 м',3,'шт'],['Водные кабеля','Кабель 10 белый','метраж уточняется',3,'шт'],['Водные кабеля','Кабель 10 чёрный','метраж уточняется',2,'шт'],['Водные кабеля','Кабель 50 · комплект','50 м',1,'компл'],
['Каппы','Каппа 5-канальная','',190,'шт'],['Каппы','Каппа 3-канальная','',7,'шт'],['Каппы','Каппа чёрная','',46,'шт'],['Каппы','Каппа чёрная узкая','',22,'шт']];

/* ---------- helpers ---------- */
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>'move-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
const newItemId=()=>Date.now()*100+Math.floor(Math.random()*100);
const clone=o=>JSON.parse(JSON.stringify(o));
const fmtTime=e=>e.at||(e.ts?new Date(e.ts).toLocaleString('ru-RU'):'');
function plural(n,one,few,many){let a=Math.abs(n)%100,b=a%10;return a>10&&a<20?many:b===1?one:b>1&&b<5?few:many}
let toastTimer;function toast(s,action){let t=$('toast');t.innerHTML='<span>'+esc(s)+'</span>'+(action?'<button type="button" id="toastAct">'+esc(action.label)+'</button>':'');t.classList.add('on');clearTimeout(toastTimer);
  if(action)$('toastAct').onclick=()=>{clearTimeout(toastTimer);t.classList.remove('on');action.run()};toastTimer=setTimeout(()=>t.classList.remove('on'),action?8000:2800)}
function show(s){$('modal').innerHTML=s;$('shade').classList.add('open');$('shade').onclick=e=>{if(e.target.id==='shade')hide()};let c=$('close');if(c)c.onclick=hide;let k=$('cancel');if(k)k.onclick=hide}
function hide(){$('shade').classList.remove('open')}
function readQty(value,max){let n=Number.parseInt(value,10);return Number.isInteger(n)&&n>0&&n<=max?n:0}
class Fail extends Error{}
const fail=msg=>{throw new Fail(msg)};

/* ---------- model ---------- */
const CAT_ORDER=['Щиты','Водные кабеля','Сопли','32ые кабеля','Каппы'];
// Порядок категорий: сначала как расставил админ (meta/app.catOrder), затем стандартный, затем новые.
const allCats=()=>{let have=new Set(db.items.map(x=>x.cat)),saved=Array.isArray(db.catOrder)?[...db.catOrder]:[];
  // стандартная категория, которой нет в сохранённом порядке (например новая «Сопли»), встаёт сразу после своей соседки
  if(saved.length)CAT_ORDER.forEach((c,i)=>{if(saved.includes(c))return;let prev=CAT_ORDER.slice(0,i).reverse().find(p=>saved.includes(p));saved.splice(prev?saved.indexOf(prev)+1:0,0,c)});
  return [...new Set([...saved,...CAT_ORDER,...db.items.map(x=>x.cat)])].filter(c=>have.has(c)||CAT_ORDER.includes(c))};
const LEGACY_NAMES={'Сопля 35':'КГ 35мм²х5 сопля','Сопля 25':'КГ 25мм²х5 сопля','Кабель 25':'КГ 25мм²х5 кабель','Кабель 35':'КГ 35мм²х5 кабель','Кабель 16':'КГ 16мм²х5 кабель','Кабель 10':'КГ 10мм²х5 кабель','Кабель 10 белый':'КГ 10мм²х5 кабель белый','Кабель 10 чёрный':'КГ 10мм²х5 кабель чёрный'};
let db={items:[],events:[],points:[],manualOrder:{},venues:[],tasks:[]};

function normalizeItem(x){
  if(['Вводные кабеля','Вводные кабели','95-е кабели'].includes(x.cat))x.cat='Водные кабеля';
  if(x.cat==='32-е кабели')x.cat='32ые кабеля';
  if(x.cat==='Водные кабеля'&&/сопл/i.test(String(x.name||'')))x.cat='Сопли';
  if(x.cat==='Сопли'&&/перемычк/i.test(String(x.name||'')))x.cat='Водные кабеля';
  let old=x.name;
  if(old==='Сопля 35')x.size='17 м';else if(old==='Сопля 25')x.size='18 м';
  if(LEGACY_NAMES[old])x.name=LEGACY_NAMES[old];
  x.name=String(x.name||'').replace(/^\d+\s+(?=КГ)/,'');
  if(old==='Сопля 95 · комплект'||old==='Перемычка 95 · комплект')x.size=String(x.size||'').replace(/ · метраж можно уточнить/,'');
  x.id=+x.id;x.qty=+x.qty||0;x.size=x.size??'';x.unit=x.unit||'шт';x.note=x.note||'';delete x._draft;
  x.moves=(Array.isArray(x.moves)?x.moves:[]).filter(m=>m&&+m.qty>0);
  x.fixed=(Array.isArray(x.fixed)?x.fixed:[]).filter(m=>m&&+m.qty>0);
  x.moves.forEach(m=>{m.qty=+m.qty;if(!m.id)m.id=uid()});
  x.fixed.forEach(m=>{m.qty=+m.qty;m.type='fixed';if(!m.id)m.id=uid()});
  return x;
}
function dedupeMoveIds(items){let seen=new Set;items.forEach(x=>[...x.moves,...x.fixed].forEach(m=>{if(seen.has(String(m.id)))m.id=uid();seen.add(String(m.id))}))}
const seedItems=()=>original.map((a,i)=>normalizeItem({id:i+1,cat:a[0],name:a[1],size:a[2],qty:a[3],unit:a[4],moves:[],fixed:[],note:''}));
const moveRows=(x,type)=>x.moves.filter(m=>m.type===type&&m.qty>0);
const outQty=x=>moveRows(x,'out').reduce((n,m)=>n+m.qty,0);
const badQty=x=>moveRows(x,'repair').reduce((n,m)=>n+m.qty,0);
const fixedQty=x=>x.fixed.reduce((n,p)=>n+(+p.qty||0),0);
const committedQty=x=>fixedQty(x)+outQty(x)+badQty(x);
const available=x=>Math.max(0,x.qty-committedQty(x));
const inventoryIssues=()=>db.items.filter(x=>!Number.isInteger(x.qty)||x.qty<0||committedQty(x)>x.qty||x.moves.some(m=>!Number.isInteger(m.qty))||x.fixed.some(m=>!Number.isInteger(m.qty))).map(x=>x.name+' — занято '+committedQty(x)+' из '+x.qty);

/* ---------- changes: one entry point for both storage modes ---------- */
function makeCtx(map){
  const ctx={events:[],points:[],
    get(id){const x=map.get(id);if(!x)fail('Позиция не найдена — обновите страницу');return x},
    put(x){map.set(x.id,x)},
    addPoint(p){ctx.points.push(p)},
    log(x,action,qty,place,person,note){ctx.events.push({id:'event-'+uid(),at:new Date().toLocaleString('ru-RU'),ts:Date.now(),itemId:x.id,name:x.name,qty,place:place||'',person:person||'',action,note:note||'',by:store.user?.email||''})}};
  return ctx;
}
// isAdmin: может добавлять/менять позиции, порядок и восстанавливать копию. Локально — всегда да.
const store={mode:'local',user:null,cloud:null,itemsLoaded:false,denied:false,error:'',isAdmin:true};
/* Заставка: показываем, пока нет ни экрана входа, ни данных склада. */
const SPLASH_T0=Date.now();let splashDone=false;
function splashText(t){let e=document.getElementById('splashTxt');if(e&&!splashDone)e.textContent=t}
function hideSplash(){if(splashDone)return;splashDone=true;let el=document.getElementById('splash');if(!el)return;let wait=Math.max(0,(window.SKLAD_TEST?1500:350)-(Date.now()-SPLASH_T0));setTimeout(()=>{el.classList.add('gone');setTimeout(()=>el.remove(),400)},wait)}
setTimeout(hideSplash,15000);
const adminOnly=()=>{if(store.isAdmin)return false;toast('Это может делать только администратор');return true};
const api=()=>store.mode==='cloud'?store.cloud:local;
function errText(err){
  let c=err&&err.code||'';
  if(c==='permission-denied')return 'Нет доступа к базе — ваш email не добавлен в список сотрудников';
  if(c==='unavailable'||c==='failed-precondition'||!navigator.onLine)return 'Нет связи с базой — операция не сохранена, попробуйте ещё раз';
  return 'Не удалось сохранить: '+(c||err&&err.message||'ошибка');
}
// fn(ctx) changes fresh copies of items (ctx.get/put) and may call fail(msg) to cancel everything.
// opts.undo: после успеха показать «Отменить» — вернёт позиции как было, если их никто не успел изменить.
async function commit(ids,fn,okMsg,opts={}){
  try{let r=await api().commit(ids,fn);if(okMsg)toast(okMsg,opts.undo&&r&&r.pre.size?{label:'Отменить',run:()=>undoCommit(r.pre,r.post)}:null);return true}
  catch(err){console.error(err);toast(err instanceof Fail?err.message:errText(err));return false}
}

// Сравнение без учёта порядка ключей (Firestore может вернуть поля в другом порядке).
const stable=o=>JSON.stringify(o,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.keys(v).sort().reduce((a,key)=>(a[key]=v[key],a),{}):v);
const core=x=>x?{qty:x.qty,moves:x.moves,fixed:x.fixed}:null;
async function undoCommit(pre,post){
  let ids=[...pre.keys()];
  await commit(ids,ctx=>{let first=null;ids.forEach(id=>{let cur=ctx.get(id);if(stable(core(cur))!==stable(core(post.get(id))))fail('Позицию уже изменили — отменить нельзя');let back=clone(pre.get(id));ctx.put(back);first=first||back});ctx.log(first,'отмена последнего действия',0,'',store.user?staffName(store.user.email):'')},'Действие отменено');
}

/* ---------- local storage mode ---------- */
const KP=window.SKLAD_TEST?'sklad-test':'rental-stock-v2',LOCAL_KEY=KP+(window.SKLAD_TEST?'-v1':''),MIGR_KEY=KP+'-backup-before-movements',LATEST_KEY=KP+'-backup-latest',RESTORE_KEY=KP+'-backup-before-restore';
function saveLocal(){let json=JSON.stringify(db);try{localStorage.setItem(LOCAL_KEY,json)}catch(err){alert('Не удалось сохранить данные в браузере (память переполнена или запрещена). Скачайте резервную копию, чтобы не потерять изменения.');return false}try{localStorage.setItem(LATEST_KEY,json)}catch(err){}return true}
function loadLocal(){
  let d=null;try{d=JSON.parse(localStorage.getItem(LOCAL_KEY)||'null')}catch(err){}
  if(!d||!Array.isArray(d.items)){try{let r=JSON.parse(localStorage.getItem(LATEST_KEY)||localStorage.getItem(MIGR_KEY)||'null');if(r&&Array.isArray(r.items))d=r}catch(err){}}
  if(!d||!Array.isArray(d.items))d={items:seedItems(),events:[]};
  d.events=Array.isArray(d.events)?d.events:[];
  d.items.forEach(x=>{if(!Array.isArray(x.fixed))x.fixed=[]});
  // Earlier prototype (v1): copy quantities once.
  let oldDb=null;try{oldDb=JSON.parse(localStorage.getItem('rental-stock-prototype-v1')||'null');if(oldDb&&!Array.isArray(oldDb))oldDb=Array.isArray(oldDb.items)?Object.assign(oldDb.items,{events:oldDb.events}):null}catch(err){oldDb=null}
  if(oldDb&&!d.migratedFromV1){for(const it of d.items){let o=oldDb.find(x=>x.name===it.name&&x.size===it.size);if(o){it.qty=o.qty;it.out=o.out||0;it.note=o.note||it.note}}d.events=[...(oldDb.events||[]),...d.events];d.migratedFromV1=true}
  if(!d.clarifiedIncoming){d.items.forEach(x=>{if(x.cat==='95-е кабели')x.cat='Водные кабеля'});d.items=d.items.filter(x=>!(x.cat==='Водные кабеля'&&x.name==='Вводной кабель'&&x.qty===0));if(!d.items.some(x=>x.name==='Кабель 50 · комплект'&&x.size==='50 м'))d.items.push({id:Math.max(0,...d.items.map(x=>+x.id))+1,cat:'Водные кабеля',name:'Кабель 50 · комплект',size:'50 м',qty:1,unit:'компл',fixed:[],note:''});d.clarifiedIncoming=true}
  // One-time conversion of legacy per-item counters into separate movement records (with a backup first).
  if(!d.movementModelV1){try{localStorage.setItem(MIGR_KEY,JSON.stringify(d))}catch(err){}d.items.forEach(x=>{x.moves=Array.isArray(x.moves)?x.moves:[];if(x.out>0)x.moves.push({id:'legacy-out-'+x.id,type:'out',tripId:x.tripId||'legacy-'+(x.outPlace||'unknown'),place:x.outPlace||'Место не указано',qty:+x.out,person:x.person||'',at:new Date().toISOString()});x.fixed=(x.fixed||[]).filter(f=>f.qty>0).map((f,i)=>({...f,id:f.id||'legacy-fixed-'+x.id+'-'+i,type:'fixed'}));if(x.bad>0)x.moves.push({id:'legacy-repair-'+x.id,type:'repair',place:x.faultPlace||'Место не указано',qty:+x.bad,person:x._tripPerson||'',note:x.faultNote||'',at:new Date().toISOString()});['out','outPlace','tripId','person','bad','faultPlace','faultNote','_tripPerson'].forEach(k=>delete x[k])});d.movementModelV1=true}
  d.items.forEach(normalizeItem);dedupeMoveIds(d.items);
  d.points=Array.isArray(d.points)?d.points:[];d.venues=Array.isArray(d.venues)?d.venues:[];
  if(window.SKLAD_TEST&&!d.demoChecks){let ago=n=>new Date(Date.now()-n*864e5).toISOString().slice(0,10);if(d.items[0])d.items[0].checks=[{id:'c-demo1',date:ago(240),kind:'Замер изоляции',ok:true,note:'пример',by:'Алик'}];if(d.items[1])d.items[1].checks=[{id:'c-demo2',date:ago(170),kind:'Осмотр',ok:true,note:'пример',by:'Алик'}];if(d.items[2])d.items[2].checks=[{id:'c-demo3',date:ago(30),kind:'Проверка УЗО',ok:true,note:'пример',by:'Алик'}];d.demoChecks=true}
  if(window.SKLAD_TEST&&!d.demoVenues){d.venues.push({id:'v-demo1',name:'Rixos Almaty (пример)',address:'Алматы, пр. Сейфуллина, 506/99',connection:'Щит 400А в техпомещении, кулачки',distance:60,kappas:12,note:'Заезд со двора, ключ у охраны'},{id:'v-demo2',name:'Алматы Театр (пример)',address:'Алматы, ул. Кабанбай батыра',connection:'CEE 125А за сценой',distance:35,kappas:8,note:''});d.demoVenues=true}d.manualOrder=d.manualOrder&&typeof d.manualOrder==='object'?d.manualOrder:{};
  return d;
}
const local={
  async commit(ids,fn){
    let map=new Map;ids.forEach(id=>{let x=db.items.find(i=>i.id===id);if(x)map.set(id,clone(x))});
    let pre=new Map([...map].map(([k,v])=>[k,clone(v)])),ctx=makeCtx(map);fn(ctx);
    for(const [id,x] of map){let i=db.items.findIndex(a=>a.id===id);if(i>=0)db.items[i]=x;else db.items.push(x)}
    ctx.points.forEach(p=>{if(!db.points.includes(p))db.points.push(p)});
    db.events.unshift(...ctx.events.reverse());if(db.events.length>5000)db.events.length=5000;
    saveLocal();render();return {pre,post:new Map([...map].map(([k,v])=>[k,clone(v)]))};
  },
  async reorder(cat,ids){ids.forEach((id,i)=>{let x=db.items.find(a=>a.id===id);if(x)x.sortOrder=i});db.manualOrder={...db.manualOrder,[cat]:true};saveLocal();render()},
  async replaceAll(nd){try{localStorage.setItem(RESTORE_KEY,JSON.stringify(db))}catch(err){}let keep={calcNorms:db.calcNorms,tasks:db.tasks,catOrder:db.catOrder,reminders:db.reminders};db=nd;db.venues=db.venues||[];if(!db.calcNorms&&keep.calcNorms)db.calcNorms=keep.calcNorms;db.tasks=db.tasks||keep.tasks||[];if(!db.catOrder&&keep.catOrder)db.catOrder=keep.catOrder;saveLocal();render()},
  async saveVenue(v){db.venues=db.venues||[];let i=db.venues.findIndex(z=>z.id===v.id);if(i>=0)db.venues[i]=v;else db.venues.push(v);saveLocal();render()},
  async deleteVenue(id){db.venues=(db.venues||[]).filter(z=>z.id!==id);saveLocal();render()},
  async saveNorms(n){db.calcNorms=n;saveLocal()},
  async saveCatOrder(o){if(adminOnly())return;db.catOrder=o;saveLocal();render()},
  async createTasks(list){db.tasks=[...list,...(db.tasks||[])];saveLocal();render()},
  async loadAllEvents(){return db.events},
  async deleteEvents(list){let del=new Set(list);db.events=db.events.filter(e=>!del.has(e));saveLocal();render()},
  async createTask(t){db.tasks=[t,...(db.tasks||[])];saveLocal();render()},
  async updateTask(id,f){let t=(db.tasks||[]).find(z=>z.id===id);if(!t)fail('Задача уже удалена');Object.assign(t,f);saveLocal();render()},
  async deleteTask(id){db.tasks=(db.tasks||[]).filter(z=>z.id!==id);saveLocal();render()},
  async saveReminder(r){db.reminders=[r,...(db.reminders||[])];saveLocal();remBadge()},
  async updateReminder(id,f){let r=(db.reminders||[]).find(z=>z.id===id);if(!r)fail('Напоминание уже удалено');Object.assign(r,f);saveLocal();remBadge()},
  async deleteReminder(id){db.reminders=(db.reminders||[]).filter(z=>z.id!==id);saveLocal();remBadge()},
  async logEvent(e){db.events.unshift(e);saveLocal()},
  async sendNotice(n){db.notices=[{...n,id:'n-'+uid()},...(db.notices||[])].slice(0,50);saveLocal()}
};

/* ---------- cloud mode (Firebase) ---------- */
async function initCloud(cfg){
  const base='https://www.gstatic.com/firebasejs/10.12.2/';
  const [appM,authM,fs]=await Promise.all([import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-firestore.js')]);
  const app=appM.initializeApp(cfg),auth=authM.getAuth(app);
  let fdb;try{fdb=fs.initializeFirestore(app,{localCache:fs.persistentLocalCache({tabManager:fs.persistentMultipleTabManager()})})}catch(err){fdb=fs.getFirestore(app)}
  const itemsCol=fs.collection(fdb,'items'),eventsCol=fs.collection(fdb,'events'),metaRef=fs.doc(fdb,'meta','app');
  const itemRef=id=>fs.doc(itemsCol,String(id));
  let unsub=[];
  const onErr=err=>{console.error(err);if(err.code==='permission-denied'){store.denied=true;render()}else toast('Ошибка связи с базой: '+(err.code||err.message))};
  const cloud={
    signIn:(e,p)=>authM.signInWithEmailAndPassword(auth,e,p),
    signOut:()=>authM.signOut(auth),
    resetPassword:e=>authM.sendPasswordResetEmail(auth,e),
    // Пуш: подписка этого устройства (FCM) и запись токена в pushTokens, чтобы напоминание дошло тому, кто оформил выезд.
    // force: выбросить старую подписку этого устройства (например, от прежней иконки) и получить новую.
    async registerPush(force){
      let vapid=cfg.vapidKey||window.FIREBASE_VAPID_KEY;if(!vapid)throw new Error('уведомления ещё не настроены');
      let mm=await import(base+'firebase-messaging.js');if(!(await mm.isSupported()))throw new Error('браузер не поддерживает');
      let reg=await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready;
      let msg=mm.getMessaging(app),old='';try{old=localStorage.getItem('sklad-push')||''}catch(err){}
      if(force){try{await mm.deleteToken(msg)}catch(err){console.warn('deleteToken',err)}try{let sub=await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe()}catch(err){console.warn('unsubscribe',err)}}
      let token=await mm.getToken(msg,{vapidKey:vapid,serviceWorkerRegistration:reg});if(!token)throw new Error('нет токена');
      await fs.setDoc(fs.doc(fdb,'pushTokens',token),{email:String(auth.currentUser.email||'').toLowerCase(),token,ua:navigator.userAgent.slice(0,180),ts:fs.serverTimestamp()});
      try{localStorage.setItem('sklad-push',token)}catch(err){}
      if(old&&old!==token)fs.deleteDoc(fs.doc(fdb,'pushTokens',old)).catch(err=>console.warn('old token',err));
      return token},
    // История читается только по кнопке, чтобы не тратить бесплатный лимит чтений при каждом открытии.
    async saveVenue(v){await fs.setDoc(fs.doc(fdb,'venues',v.id),clone(v))},
    async deleteVenue(id){await fs.deleteDoc(fs.doc(fdb,'venues',id))},
    async loadItemEvents(id){let s=await fs.getDocs(fs.query(eventsCol,fs.where('itemId','==',id),fs.limit(60)));return s.docs.map(d=>{let e=d.data({serverTimestamps:'estimate'});return {...e,ts:e.ts&&e.ts.toMillis?e.ts.toMillis():(e.clientTs||0)}}).sort((a,b)=>b.ts-a.ts)},
    async loadEventsSince(ms){let s=await fs.getDocs(fs.query(eventsCol,fs.where('ts','>=',fs.Timestamp.fromMillis(ms)),fs.orderBy('ts','desc'),fs.limit(3000)));return s.docs.map(d=>{let e=d.data({serverTimestamps:'estimate'});return {...e,ts:e.ts&&e.ts.toMillis?e.ts.toMillis():(e.clientTs||0)}})},
    async loadEvents(){let s=await fs.getDocs(fs.query(eventsCol,fs.orderBy('ts','desc'),fs.limit(HIST_LIMIT)));return s.docs.map(d=>{let e=d.data({serverTimestamps:'estimate'});return {...e,_doc:d.id,ts:e.ts&&e.ts.toMillis?e.ts.toMillis():(e.clientTs||0)}})},
    // Очистка истории (только админ, см. правила). _doc — id документа в базе.
    async loadAllEvents(){if(!navigator.onLine)fail('Нет интернета');let s=await fs.getDocsFromServer(eventsCol);return s.docs.map(d=>{let e=d.data();return {...e,_doc:d.id,ts:e.ts&&e.ts.toMillis?e.ts.toMillis():(e.clientTs||0)}})},
    async deleteEvents(list){if(!navigator.onLine)fail('Нет интернета');for(let i=0;i<list.length;i+=400){let b=fs.writeBatch(fdb);list.slice(i,i+400).forEach(e=>b.delete(fs.doc(eventsCol,e._doc)));await b.commit()}},
    async commit(ids,fn){
      if(!navigator.onLine)fail('Нет интернета — операция не сохранена');
      let res=null;
      await fs.runTransaction(fdb,async tx=>{
        let map=new Map,raw=new Set;
        for(const id of ids){let s=await tx.get(itemRef(id));if(s.exists()){raw.add(id);map.set(id,normalizeItem(s.data()))}}
        let pre=new Map([...map].map(([k,v])=>[k,clone(v)])),ctx=makeCtx(map);fn(ctx);res={pre,post:new Map([...map].map(([k,v])=>[k,clone(v)]))};
        // Сотрудник по правилам меняет только moves/fixed/checks: пишем только их, чтобы поправки при чтении (например категория «Сопли») не мешали.
        for(const [id,x] of map){if(store.isAdmin||!raw.has(id))tx.set(itemRef(id),clone(x));else{let u={moves:clone(x.moves),fixed:clone(x.fixed)};if(x.checks!==undefined)u.checks=clone(x.checks);tx.update(itemRef(id),u)}}
        if(ctx.points.length)tx.set(metaRef,{points:fs.arrayUnion(...ctx.points)},{merge:true});
        ctx.events.forEach(e=>tx.set(fs.doc(eventsCol),{...e,clientTs:e.ts,ts:fs.serverTimestamp()}));
      });
      return res;
    },
    async createTask(t){if(!navigator.onLine)fail('Нет интернета — задача не отправлена');await fs.setDoc(fs.doc(fdb,'tasks',t.id),clone(t))},
    async updateTask(id,f){if(!navigator.onLine)fail('Нет интернета — изменение не сохранено');await fs.updateDoc(fs.doc(fdb,'tasks',id),clone(f))},
    // id начинается со времени — по нему берём последние без отдельного индекса.
    async sendNotice(n){await fs.setDoc(fs.doc(fdb,'notices','n-'+String(Date.now()).padStart(15,'0')+'-'+Math.random().toString(36).slice(2,8)),clone(n))},
    async logEvent(e){await fs.setDoc(fs.doc(eventsCol),{...e,clientTs:e.ts,ts:fs.serverTimestamp()})},
    async deleteTask(id){if(!navigator.onLine)fail('Нет интернета — задача не удалена');await fs.deleteDoc(fs.doc(fdb,'tasks',id))},
    async saveReminder(r){if(!navigator.onLine)fail('Нет интернета — напоминание не сохранено');await fs.setDoc(fs.doc(fdb,'reminders',r.id),clone(r))},
    async updateReminder(id,f){if(!navigator.onLine)fail('Нет интернета — изменение не сохранено');await fs.updateDoc(fs.doc(fdb,'reminders',id),clone(f))},
    async deleteReminder(id){if(!navigator.onLine)fail('Нет интернета — напоминание не удалено');await fs.deleteDoc(fs.doc(fdb,'reminders',id))},
    async saveCatOrder(o){if(adminOnly())return;await fs.setDoc(metaRef,{catOrder:o},{merge:true})},
    async createTasks(list){if(!navigator.onLine)fail('Нет интернета — задачи не отправлены');let b=fs.writeBatch(fdb);list.forEach(t=>b.set(fs.doc(fdb,'tasks',t.id),clone(t)));await b.commit()},
    async saveNorms(n){await fs.setDoc(metaRef,{calcNorms:n},{merge:true})},
    async reorder(cat,ids){let b=fs.writeBatch(fdb);ids.forEach((id,i)=>b.update(itemRef(id),{sortOrder:i}));b.set(metaRef,{manualOrder:{[cat]:true}},{merge:true});await b.commit()},
    async replaceAll(nd,action){
      let keep=new Set(nd.items.map(x=>String(x.id))),ops=[];
      db.items.map(x=>String(x.id)).filter(id=>!keep.has(id)).forEach(id=>ops.push(b=>b.delete(itemRef(id))));
      nd.items.forEach(x=>ops.push(b=>b.set(itemRef(x.id),clone(x))));
      ops.push(b=>b.set(metaRef,{points:nd.points||[],manualOrder:nd.manualOrder||{},...(db.calcNorms?{calcNorms:clone(db.calcNorms)}:{}),...(db.catOrder?{catOrder:clone(db.catOrder)}:{})}));
      let evs=(nd.events||[]).slice(0,300).reverse(),now=Date.now();
      evs.forEach((e,i)=>ops.push(b=>b.set(fs.doc(eventsCol),{...clone(e),imported:true,ts:fs.Timestamp.fromMillis(e.ts||now-(evs.length-i)*1000)})));
      ops.push(b=>b.set(fs.doc(eventsCol),{id:'event-'+uid(),at:new Date().toLocaleString('ru-RU'),name:'Вся база',qty:nd.items.length,place:'',person:'',action:action||'загрузка данных',note:'',by:store.user?.email||'',ts:fs.serverTimestamp()}));
      for(let i=0;i<ops.length;i+=400){let b=fs.writeBatch(fdb);ops.slice(i,i+400).forEach(f=>f(b));await b.commit()}
    }
  };
  authM.onAuthStateChanged(auth,user=>{
    unsub.forEach(f=>f());unsub=[];store.user=user;store.denied=false;store.itemsLoaded=false;store.isAdmin=false;
    db={items:[],events:[],points:[],manualOrder:{},venues:[],tasks:[],reminders:[]};
    if(!user){showLogin();render();return}
    hideLogin();render();
    try{if(window.Notification&&Notification.permission==='granted'&&localStorage.getItem('sklad-push'))cloud.registerPush().catch(err=>console.warn('push refresh',err))}catch(err){}
    unsub.push(fs.onSnapshot(fs.doc(fdb,'config','access'),s=>{let a=(s.data()||{}).admins;store.isAdmin=Array.isArray(a)&&a.map(e=>String(e).toLowerCase()).includes(String(user.email||'').toLowerCase());let em=(s.data()||{}).emails;store.staff=Array.isArray(em)?[...new Set(em.map(e=>String(e).trim().toLowerCase()))].filter(e=>/^[^\s"'@]+@[^\s"'@]+$/.test(e)):[];let nm=(s.data()||{}).names;store.names=nm&&typeof nm==='object'?nm:{};scheduleRender()},err=>console.error(err)));
    unsub.push(fs.onSnapshot(itemsCol,s=>{db.items=s.docs.map(d=>normalizeItem(d.data()));store.itemsLoaded=true;store.denied=false;scheduleRender()},onErr));
    unsub.push(fs.onSnapshot(fs.collection(fdb,'venues'),s=>{db.venues=s.docs.map(d=>({...d.data(),id:d.id}));scheduleRender()},err=>console.error('venues',err)));
    unsub.push(fs.onSnapshot(fs.query(fs.collection(fdb,'notices'),fs.where('to','array-contains',String(user.email||'').toLowerCase()),fs.orderBy(fs.documentId()),fs.limitToLast(30)),s=>{if(s.metadata.fromCache)return;db.notices=s.docs.map(d=>({...d.data(),id:d.id}));announceNotices()},err=>console.error('notices',err)));
    unsub.push(fs.onSnapshot(fs.query(fs.collection(fdb,'tasks'),fs.orderBy('createdAt','desc'),fs.limit(150)),s=>{db.tasks=s.docs.map(d=>({...d.data(),id:d.id}));if(!s.metadata.fromCache)announceTasks();scheduleRender()},err=>console.error('tasks',err)));
    unsub.push(fs.onSnapshot(fs.query(fs.collection(fdb,'reminders'),fs.orderBy('createdAt','desc'),fs.limit(300)),s=>{db.reminders=s.docs.map(d=>({...d.data(),id:d.id}));if(!s.metadata.fromCache)remCheckDue();else remBadge()},err=>console.error('reminders',err)));
    unsub.push(fs.onSnapshot(metaRef,s=>{let m=s.data()||{};db.points=Array.isArray(m.points)?m.points:[];db.manualOrder=m.manualOrder||{};db.calcNorms=Array.isArray(m.calcNorms)?m.calcNorms:null;db.catOrder=Array.isArray(m.catOrder)?m.catOrder:null;scheduleRender()},onErr));
  });
  return cloud;
}
// Live updates from other staff should not wipe a number the user is typing right now.
let renderPending=false;
function scheduleRender(){let a=document.activeElement;if(a&&a.matches&&a.matches('#content input')){if(!renderPending){renderPending=true;a.addEventListener('blur',()=>{renderPending=false;render()},{once:true})}return}render()}

/* ---------- login ---------- */
// Сотрудники входят по короткому логину; в Firebase это адрес логин@alt-sklad.app без настоящего ящика.
const LOGIN_DOMAIN='alt-sklad.app';
const toEmail=s=>{s=String(s||'').trim().toLowerCase();return s.includes('@')?s:s+'@'+LOGIN_DOMAIN};
const loginName=email=>String(email||'').replace('@'+LOGIN_DOMAIN,'');
// Имя сотрудника для записей: из config/access.names по логину (alik → «Алик»), иначе логин с большой буквы.
const staffName=email=>{let e=String(email||'').toLowerCase(),n=(store.names||{})[loginName(e)];if(n)return String(n);let l=loginName(e);return l.charAt(0).toUpperCase()+l.slice(1)};
function showLogin(){
  $('login').classList.add('open');
  $('loginForm').onsubmit=async e=>{e.preventDefault();let email=toEmail($('loginEmail').value),pass=$('loginPass').value,btn=$('loginBtn');$('loginErr').textContent='';btn.disabled=true;btn.textContent='Вход…';
    try{await store.cloud.signIn(email,pass)}catch(err){let c=err.code||'';$('loginErr').textContent=c==='auth/invalid-credential'||c==='auth/wrong-password'||c==='auth/user-not-found'||c==='auth/invalid-email'?'Неверный логин или пароль':c==='auth/too-many-requests'?'Слишком много попыток. Подождите несколько минут.':c==='auth/network-request-failed'?'Нет интернета':'Не удалось войти: '+c}
    finally{btn.disabled=false;btn.textContent='Войти'}};
  $('loginReset').onclick=async()=>{let raw=$('loginEmail').value.trim();if(!raw.includes('@')){$('loginErr').textContent='Чтобы сменить пароль, обратитесь к владельцу склада — он сбросит его в настройках.';return}let email=toEmail(raw);try{await store.cloud.resetPassword(email);$('loginErr').textContent='Письмо для смены пароля отправлено на '+email}catch(err){$('loginErr').textContent='Не удалось отправить письмо: '+(err.code||'')}};
}
function hideLogin(){$('login').classList.remove('open');$('loginPass').value=''}

/* ---------- rendering ---------- */
let screen='Склад',opened=new Set(),drafts={},addTarget=null;
// Запоминаем вкладку и раскрытые категории, чтобы после закрытия приложение открылось там же.
const UI_KEY=KP+'-ui',SCREENS=['Склад','Точки','На выезде','Стационар','Ремонт','Задачи'];
try{let u=JSON.parse(localStorage.getItem(UI_KEY)||'null');if(u){if(SCREENS.includes(u.screen))screen=u.screen;if(Array.isArray(u.opened))opened=new Set(u.opened.map(String))}}catch(err){}
let uiSaved='';function saveUi(){let j=JSON.stringify({screen,opened:[...opened]});if(j===uiSaved)return;uiSaved=j;try{localStorage.setItem(UI_KEY,j)}catch(err){}}
// Последние точки выдачи (до 3) — первыми в списке «Куда».
const RECENT_KEY=KP+'-recent';function recentPlaces(){try{let r=JSON.parse(localStorage.getItem(RECENT_KEY)||'[]');return Array.isArray(r)?r.map(String):[]}catch(err){return []}}
function rememberPlace(v){if(!v)return;try{localStorage.setItem(RECENT_KEY,JSON.stringify([v,...recentPlaces().filter(x=>x!==v)].slice(0,3)))}catch(err){}}

// Довоз: дополнительная выдача на уже оформленный выезд (тот же tripId) или стационарную точку.
function startAdd(t){addTarget=t;drafts={};screen='Склад';$('search').value='';$('searchClear').classList.remove('on');render();window.scrollTo(0,0);toast('Выберите, что довезти на «'+t.place+'»')}
const SUBTITLES={'Склад':'','Задачи':'Поручения сотрудникам','Точки':'Площадки: адрес, подключение, расстояние, каппы','На выезде':'Выдано на мероприятия · можно оформить возврат','Стационар':'Оборудование, закреплённое за точками','Ремонт':'Оборудование с неисправностями · учёт до ремонта'};
function renderChrome(){
  let cloud=store.mode==='cloud';
  $('userbox').innerHTML=cloud&&store.user?'<button class="themebtn'+(pushOn()?' on':'')+'" id="pushBtn" type="button" title="'+(pushOn()?'Уведомления включены':'Включить уведомления')+'">'+BELL+'</button>':'';
  $('menuUser').innerHTML=cloud&&store.user?'<div class="menuwho">'+esc(staffName(store.user.email))+(store.isAdmin?' · админ':'')+'</div><button class="action menuitem danger" id="logout" type="button">Выйти из аккаунта</button>':'';
  if($('menuChecks')){let n=store.mode!=='cloud'||store.itemsLoaded?checksDueCount():0;$('menuChecks').innerHTML='Проверки и ТО'+(n?' <em class="menucnt">'+n+'</em>':'');$('moreBtn').classList.toggle('dot',n>0)}
  if($('pushBtn'))$('pushBtn').onclick=()=>pushOn()?checkPush():enableNotifications();
  if($('logout'))$('logout').onclick=()=>{if(confirm('Выйти из аккаунта на этом устройстве?'))store.cloud.signOut()};
  $('bottomnote').textContent=cloud?'Данные общие для всех сотрудников и обновляются автоматически.':'Данные хранятся только в этом браузере. Для общей работы откройте облачную версию приложения.';
}
function render(){try{remBadge()}catch(err){}
  renderChrome();
  let cloud=store.mode==='cloud',content=$('content');
  if(cloud&&(store.error||!store.user||store.denied||!store.itemsLoaded)){
    ['sumStock','sumOut','sumFixed'].forEach(id=>$(id).textContent='—');$('nav').innerHTML='';$('issuebar').classList.remove('show');$('add').style.display='none';
    if(store.error||store.denied||(!store.user&&$('login').classList.contains('open')))hideSplash();else splashText(store.user?'Загружаем склад…':'Подключение…');
    content.innerHTML=store.error?'<div class="empty warn"><b>Не удалось подключиться к базе</b><br>'+esc(store.error)+'<br><br><button class="action" onclick="location.reload()">Повторить</button></div>':store.denied?'<div class="empty warn"><b>Доступ закрыт</b><br>Логин '+esc(loginName(store.user?.email))+' не добавлен в список сотрудников. Попросите владельца склада добавить его.</div>':store.user?'<div class="empty">Загрузка данных склада…</div>':'<div class="empty">Войдите, чтобы открыть склад</div>';
    return;
  }
  hideSplash();saveUi();
  $('restore').style.display=store.isAdmin?'':'none';
  if(cloud&&!db.items.length){renderSetup();return}
  let items=db.items,outPointSet=new Set(items.flatMap(x=>moveRows(x,'out').map(m=>m.tripId||m.id))),pointSet=new Set(items.flatMap(x=>x.fixed.map(p=>p.place))),stock=items.reduce((a,x)=>a+available(x),0);
  $('sumStock').textContent=stock;$('sumOut').textContent=outPointSet.size;$('sumFixed').textContent=pointSet.size;
  $('title').textContent=screen;$('subtitle').textContent=SUBTITLES[screen];$('subtitle').style.display=SUBTITLES[screen]?'':'none';$('add').style.display=(screen==='Склад'||screen==='Задачи')&&store.isAdmin||screen==='Точки'?'':'none';$('add').textContent=screen==='Точки'?'＋ Новая точка':screen==='Задачи'?'＋ Новая задача':'＋ Новая позиция';$('add').setAttribute('aria-label',$('add').textContent.slice(2));
  let nav=[['Склад',stock],['На выезде',outPointSet.size],['Стационар',pointSet.size],['Ремонт',items.reduce((n,x)=>n+badQty(x),0)],['Точки',(db.venues||[]).length],['Задачи',openTasks().length]];
  document.querySelectorAll('.sum[data-go]').forEach(c=>c.classList.toggle('active',c.dataset.go===screen));document.querySelector('.summary').style.display=['Склад','На выезде','Стационар'].includes(screen)?'':'none';document.documentElement.style.setProperty('--barh',document.querySelector('.bar').offsetHeight+'px');
  let late=overdueTrips();$('nav').innerHTML=nav.map(([s,n])=>`<button data-screen="${s}" class="${screen===s?'active':''}"><span class="nico">${NAV_ICONS[s]}</span><span class="nlong">${s}</span><span class="nshort">${NAV_SHORT[s]||s}</span><em class="${s==='На выезде'&&late||s==='Задачи'&&openTasks().some(taskLate)?'lateem':''}${s==='Склад'||s==='Точки'?' nocount':''}${n?'':' zero'}">${s==='На выезде'&&late?late:n}</em></button>`).join('');
  document.querySelectorAll('[data-screen]').forEach(b=>b.onclick=()=>{if(screen!==b.dataset.screen){screen=b.dataset.screen;render();window.scrollTo(0,0)}});
  let q=$('search').value.toLowerCase().trim();$('search').placeholder=screen==='Склад'?'Найти оборудование…':screen==='Точки'?'Найти точку или адрес…':screen==='Задачи'?'Найти задачу…':'Найти точку или оборудование…';if(screen==='Точки')renderVenues(q);if(screen==='Задачи')renderTasks(q);
  if(screen==='Склад')renderStock(items,q);if(screen==='Склад'&&addTarget){$('content').insertAdjacentHTML('afterbegin','<div class="addbanner"><span>Довоз на «<b>'+esc(addTarget.place)+'</b>»: выберите оборудование и нажмите «Добавить»</span><button class="action small" id="addCancel">Отмена</button></div>');$('addCancel').onclick=()=>{addTarget=null;drafts={};render()}}if(screen==='На выезде')renderMoves(items,q,'out');if(screen==='Стационар')renderMoves(items,q,'fixed');if(screen==='Ремонт')renderRepair(items,q);
  let problems=inventoryIssues();if(problems.length)content.insertAdjacentHTML('afterbegin','<div class="empty warn"><b>Найдены ошибки остатков</b><br>'+problems.map(esc).join('<br>')+'</div>');
  $('add').onclick=()=>screen==='Точки'?venueModal():screen==='Задачи'?taskModal():itemModal();
  Object.keys(drafts).forEach(id=>{let x=items.find(a=>String(a.id)===id);if(!x||drafts[id]>available(x))drafts[id]=x?available(x):0});
  let count=Object.values(drafts).filter(n=>n>0).length;$('issuebar').classList.toggle('show',screen==='Склад'&&count>0);$('pickedCount').textContent=`Выбрано позиций: ${count}`;$('issueButton').textContent=addTarget?'Добавить →':'Далее →';$('issueButton').onclick=issueModal;$('issueText').onclick=()=>shareText('Отобранное',pickedText(),true);
}
function renderSetup(){
  ['sumStock','sumOut','sumFixed'].forEach(id=>$(id).textContent='0');$('nav').innerHTML='';$('add').style.display='none';
  if(!store.isAdmin){$('content').innerHTML='<div class="empty">Склад ещё не заполнен. Данные загрузит администратор.</div>';return}
  let hasLocal=false;try{hasLocal=!!localStorage.getItem(LOCAL_KEY)}catch(err){}
  $('content').innerHTML='<div class="setup"><h2>Общая база пока пустая</h2><p>Загрузите данные один раз — после этого их увидят все сотрудники.</p><button class="action primary" id="setupBackup">Загрузить из резервной копии (.json)</button>'+(hasLocal?'<button class="action" id="setupLocal">Перенести данные из этого браузера</button>':'')+'<button class="action" id="setupSeed">Начать с исходного каталога</button></div>';
  $('setupBackup').onclick=()=>$('restoreFile').click();
  if($('setupLocal'))$('setupLocal').onclick=async()=>{let d=loadLocal();if(!confirm('Загрузить в общую базу '+d.items.length+' позиций из этого браузера?'))return;await uploadAll(d,'перенос из браузера')};
  $('setupSeed').onclick=async()=>{if(!confirm('Загрузить исходный каталог ('+original.length+' позиций)?'))return;await uploadAll({items:seedItems(),events:[],points:[],manualOrder:{}},'исходный каталог')};
}
async function uploadAll(nd,action){try{await api().replaceAll(nd,action);toast('Данные загружены');return true}catch(err){console.error(err);toast(errText(err));return false}}

function row(x){
  let sizeText=x.cat==='32ые кабеля'?String(x.size||'').replace(/\s*м\s*$/,'').trim():String(x.size||'');if(/уточняется|добавится/i.test(sizeText))sizeText='';
  let place=[],outs=outQty(x),bad=badQty(x);
  if(outs)place.push('<span class="b">'+outs+' на выезде</span>');
  x.fixed.forEach(f=>place.push('<span class="b f">'+esc(f.place)+' · '+f.qty+'</span>'));
  if(bad)place.push('<span class="b r">'+bad+' неисправно</span>');
  if(!place.length)place.push('<span class="home">На складе</span>');
  let cb=checkBadge(x);if(cb)place.push(cb);
  let description='';
  if(x.cat==='32ые кабеля'&&sizeText)description=/^\d+(?:[.,]\d+)?$/.test(sizeText)?sizeText+' метров':sizeText;
  else if((x.cat==='Водные кабеля'||x.cat==='Сопли')&&sizeText){let m=sizeText.match(/^(\d+(?:[.,]\d+)?)\s*(?:м|метров)?$/i);description=m?m[1]+'м':sizeText.trim()}
  else if(sizeText)description=sizeText;
  let control='<button data-minus="'+x.id+'" aria-label="Меньше">−</button><input data-num="'+x.id+'" type="number" inputmode="numeric" min="0" max="'+available(x)+'" value="'+(drafts[x.id]||0)+'"><button data-plus="'+x.id+'" aria-label="Больше">+</button>';
  let admin=store.isAdmin;
  return '<div class="item stock-row'+((drafts[x.id]||0)>0?' picked':'')+'" data-item-id="'+x.id+'"><div class="item-name-cell">'+(admin?'<span class="drag-handle" title="Перетащить позицию" aria-label="Перетащить позицию">☰</span>':'')+'<div class="item-label" data-info="'+x.id+'"><div class="iname">'+esc(x.name)+'</div>'+(description?'<div class="desc">'+esc(description)+'</div>':'')+'<div class="stockline">На складе <b>'+available(x)+'</b> из '+x.qty+' '+esc(x.unit)+'</div></div></div><div class="unitcol">'+esc(x.qty)+' '+esc(x.unit)+'</div><div class="unitcol">'+available(x)+' '+esc(x.unit)+'</div><div class="where">'+place.join(' ')+'</div><div class="adjust">'+control+(admin?'<button class="edit" data-edit="'+x.id+'" aria-label="Редактировать">⋯</button>':'')+'</div></div>';
}
const cableSize=x=>parseInt(x.name.match(/(95|50|35|25|16|10)/)?.[0]||'0');
function orderedCategory(cat,items){
  let arr=items.filter(x=>x.cat===cat);
  if(db.manualOrder&&db.manualOrder[cat])arr.sort((a,b)=>(a.sortOrder??999999)-(b.sortOrder??999999));
  else if(cat==='Водные кабеля'||cat==='Сопли')arr.sort((a,b)=>cableSize(b)-cableSize(a));
  return arr;
}
function renderStock(items,q){
  let cats=allCats(),sortable=store.isAdmin&&!q;
  let groups=cats.map(c=>[c,orderedCategory(c,items).filter(x=>[x.name,x.size,c].join(' ').toLowerCase().includes(q))]).filter(a=>a[1].length);
  let html=groups.map(([cat,arr])=>`<section class="category ${opened.has(cat)||q?'open':''}"><div class="cathead" data-toggle="${esc(cat)}" data-cat="${esc(cat)}">${sortable?'<span class="cat-handle" title="Перетащить категорию" aria-label="Перетащить категорию">☰</span>':''}<span class="chev">›</span><span class="catname">${esc(cat)}</span><span class="catcount">${arr.length}</span></div><div class="catbody"><div class="columns"><span>Оборудование</span><span>Всего</span><span>На складе</span><span>Где находится</span><span>Взять</span></div>${arr.map(row).join('')}</div></section>`).join('');
  $('content').innerHTML=groups.length?`<div class="catlist">${html}</div>`:'<div class="empty">Оборудование не найдено</div>';
  document.querySelectorAll('[data-toggle]').forEach(el=>el.onclick=()=>{let c=el.dataset.toggle;opened.has(c)?opened.delete(c):opened.add(c);render()});
  bindAdjust();bindReorder();bindCatReorder();
  document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>itemModal(+b.dataset.edit));
  document.querySelectorAll('[data-info]').forEach(el=>el.onclick=()=>itemInfo(+el.dataset.info));
}
function qtyModal({title,info,label,max,value,button,note,noteLabel,notePh},onSave){
  show('<button class="x" id="close">×</button><h2>'+title+'</h2><p>'+info+'</p><form id="qtyForm"><div class="field"><label>'+label+'</label><input id="qtyInput" type="number" inputmode="numeric" min="1" max="'+max+'" value="'+value+'"></div>'+(note?'<div class="field"><label>'+(noteLabel||'Что случилось')+'</label><input id="noteInput" maxlength="300" placeholder="'+(notePh||'Например: повреждён разъём')+'"></div>':'')+'<div class="foot"><button class="action" type="button" id="cancel">Отмена</button><button class="action primary" id="qtySave">'+button+'</button></div></form>');
  clearOnFocus($('qtyInput'));
  $('qtyForm').onsubmit=async e=>{e.preventDefault();let n=readQty($('qtyInput').value,max);if(!n)return toast('Укажите количество от 1 до '+max);let btn=$('qtySave');btn.disabled=true;let ok=await onSave(n,note?$('noteInput').value.trim():'');btn.disabled=false;if(ok)hide()};
}
const stale=()=>fail('Запись уже изменена другим сотрудником — проверьте актуальные данные');
function renderRepair(items,q){
  let entries=items.flatMap(x=>moveRows(x,'repair').map(m=>({x,m}))).filter(({x,m})=>[x.name,x.size,m.note,m.place].join(' ').toLowerCase().includes(q));
  $('content').innerHTML=entries.length?entries.map(({x,m})=>'<section class="outcard repair-card"><div class="repair-head"><div><div class="outtitle">'+esc(x.name)+'</div><div class="outmeta">'+esc(m.place||'Место не указано')+' · '+m.qty+' '+esc(x.unit)+' в ремонте'+(m.note?' · '+esc(m.note):'')+'</div></div><button class="action primary" data-repaired="'+x.id+'" data-move="'+esc(m.id)+'">Отремонтировано</button></div></section>').join(''):'<div class="empty">В ремонте оборудования нет</div>';
  document.querySelectorAll('[data-repaired]').forEach(b=>b.onclick=()=>{let id=+b.dataset.repaired,mid=b.dataset.move,x=db.items.find(a=>a.id===id),m=x&&moveRows(x,'repair').find(a=>String(a.id)===mid);if(!m)return;
    qtyModal({title:'Вернуть из ремонта',info:esc(x.name)+' · неисправно '+m.qty+' '+esc(x.unit),label:'Сколько отремонтировано',max:m.qty,value:m.qty,button:'Вернуть на склад'},n=>commit([id],ctx=>{let it=ctx.get(id),mv=it.moves.find(a=>String(a.id)===mid&&a.type==='repair');if(!mv)stale();if(n>mv.qty)fail('В ремонте осталось только '+mv.qty);mv.qty-=n;if(!mv.qty)it.moves=it.moves.filter(a=>a!==mv);ctx.log(it,'отремонтировано',n,mv.place,mv.person,mv.note)},'Оборудование возвращено на склад',{undo:true}))});
}
function renderMoves(items,q,type){
  let entries=[];
  items.forEach(x=>{if(type==='out')moveRows(x,'out').forEach(m=>entries.push({place:m.place||'Место не указано',trip:m.tripId||m.id,x,m}));else x.fixed.forEach(m=>entries.push({place:m.place||'Место не указано',trip:m.id,x,m}))});
  let grouped=new Map;
  entries.filter(e=>(e.place+' '+e.x.name+' '+e.x.size+' '+(e.m.person||'')).toLowerCase().includes(q)).forEach(e=>{let key=type==='out'?e.trip:e.place;if(!grouped.has(key))grouped.set(key,{place:e.place,trip:e.trip,arr:[]});grouped.get(key).arr.push(e)});
  let groups=[...grouped.values()];groups.forEach(g=>{g.td=type==='out'?tripTeardown(g.arr.map(e=>e.m)):'';g.late=isOverdue(g.td)});if(type==='out')groups.sort((a,b)=>(b.late-a.late)||String(a.td||'9').localeCompare(String(b.td||'9')));
  $('content').innerHTML=groups.length?groups.map(({place,trip,arr,td,late})=>'<details class="outcard'+(late?' late':'')+'"><summary class="outhead"><div><div class="outtitle">'+esc(place)+'</div><div class="outmeta">'+(type==='out'?'Выезд':'Стационар')+' · '+mergeRows(arr).length+' '+plural(mergeRows(arr).length,'позиция','позиции','позиций')+(arr[0].m.person?' · оформил: '+esc(arr[0].m.person):'')+'</div>'+(type==='out'&&venueFor(arr.map(e=>e.m))?'<div class="vline">'+venueLine(venueFor(arr.map(e=>e.m)))+'</div>':'')+(type==='out'?'<div class="tdline">'+(td?'Демонтаж: '+esc(fmtDT(td)):'Время демонтажа не указано')+' <button class="linkbtn" data-trip-td="'+esc(trip)+'">изменить</button></div>'+tripNoteLine(trip,arr.map(e=>e.m))+'<button class="linkbtn" data-trip-text="'+esc(trip)+'">Список текстом</button>'+(late?'<div class="latewarn">Не возвращено: демонтаж закончился '+hoursAgo(td)+' назад</div>':''):tripNoteLine(place,arr.map(e=>e.m),'data-station-note'))+'</div>'+'<span class="btns">'+(type==='out'?'<button class="action" data-trip-add="'+esc(trip)+'">＋ Довезти</button><button class="action" data-transfer-trip="'+esc(trip)+'">⇄ Перевезти</button><button class="action primary" data-trip-return="'+esc(trip)+'">Вернулось на базу</button>':'<button class="action" data-fixed-add="'+esc(place)+'">＋ Добавить</button><button class="action" data-transfer-station="'+esc(place)+'">⇄ Перевезти</button><button class="action primary" data-fixed-return="'+esc(place)+'">Снять всё с точки</button>')+'</span></summary>'+mergeRows(arr).map(e=>{let g=esc(type==='out'?trip:place);return '<div class="outrow"><span><b>'+esc(e.x.name)+'</b><div class="desc">'+(e.x.size?esc(e.x.size)+' · ':'')+e.qty+' '+esc(e.x.unit)+'</div></span>'+(type==='out'?'<span class="outtools"><button data-partial="'+e.x.id+'" data-grp="'+g+'">Принять часть</button><button data-fault="'+e.x.id+'" data-grp="'+g+'">Неисправно</button></span>':'<button class="action" data-remove-fixed="'+e.x.id+'" data-grp="'+g+'">Снять с точки</button>')+'</div>'}).join('')+'</details>').join(''):'<div class="empty">Здесь пока ничего нет</div>';

  document.querySelectorAll('[data-trip-td]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();let trip=btn.dataset.tripTd,ms=db.items.flatMap(x=>moveRows(x,'out')).filter(m=>(m.tripId||m.id)===trip),ids=db.items.filter(x=>moveRows(x,'out').some(m=>(m.tripId||m.id)===trip)).map(x=>x.id);if(!ms.length)return;
    show('<button class="x" id="close">×</button><h2>Время демонтажа</h2><p>'+esc(ms[0].place)+'</p><form id="tdForm"><div class="field"><label>Демонтаж закончится</label><input type="datetime-local" id="tdInput" required value="'+toLocalInput(tripTeardown(ms))+'"></div><div class="foot"><button class="action" type="button" id="cancel">Отмена</button><button class="action primary">Сохранить</button></div></form>');
    $('tdForm').onsubmit=async e=>{e.preventDefault();let td=new Date($('tdInput').value);if(isNaN(td))return toast('Укажите дату и время');let iso=td.toISOString();
      let ok=await commit(ids,ctx=>{let first=null;ids.forEach(id=>{let x=ctx.get(id);x.moves.forEach(m=>{if(m.type==='out'&&(m.tripId||m.id)===trip){m.teardownAt=iso;first=first||[x,m]}})});if(!first)fail('Этот выезд уже закрыт');ctx.log(first[0],'демонтаж изменён',0,first[1].place,staffName(store.user?.email)||first[1].person,fmtDT(iso))},'Время демонтажа сохранено');if(ok)hide()}});
  document.querySelectorAll('[data-trip-note]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();let trip=btn.dataset.tripNote,ms=db.items.flatMap(x=>moveRows(x,'out')).filter(m=>(m.tripId||m.id)===trip),ids=db.items.filter(x=>moveRows(x,'out').some(m=>(m.tripId||m.id)===trip)).map(x=>x.id);if(!ms.length)return;
    show('<button class="x" id="close">×</button><h2>Комментарий к выезду</h2><p>'+esc(ms[0].place)+'</p><form id="tnForm"><div class="field"><label>Нюансы выезда</label><textarea id="tnInput" rows="4" maxlength="500" placeholder="Где подключаемся, кого спросить, что взять ещё…">'+esc(tripNoteOf(ms))+'</textarea></div><div class="foot"><button class="action" type="button" id="cancel">Отмена</button><button class="action primary">Сохранить</button></div></form>');
    $('tnForm').onsubmit=async e=>{e.preventDefault();let note=$('tnInput').value.trim().slice(0,500);
      let ok=await commit(ids,ctx=>{let first=null;ids.forEach(id=>{let x=ctx.get(id);x.moves.forEach(m=>{if(m.type==='out'&&(m.tripId||m.id)===trip){if(note)m.tripNote=note;else delete m.tripNote;first=first||[x,m]}})});if(!first)fail('Этот выезд уже закрыт');ctx.log(first[0],'комментарий к выезду',0,first[1].place,staffName(store.user?.email)||first[1].person,note||'удалён')},note?'Комментарий сохранён':'Комментарий удалён');if(ok)hide()}});
  document.querySelectorAll('[data-station-note]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();let place=btn.dataset.stationNote,ms=db.items.flatMap(x=>x.fixed.filter(m=>m.place===place)),ids=db.items.filter(x=>x.fixed.some(m=>m.place===place)).map(x=>x.id);if(!ms.length)return;
    show('<button class="x" id="close">×</button><h2>Комментарий к точке</h2><p>'+esc(place)+'</p><form id="snForm"><div class="field"><label>Нюансы точки</label><textarea id="snInput" rows="4" maxlength="500" placeholder="Где стоит, кто отвечает, как подключено…">'+esc(tripNoteOf(ms))+'</textarea></div><div class="foot"><button class="action" type="button" id="cancel">Отмена</button><button class="action primary">Сохранить</button></div></form>');
    $('snForm').onsubmit=async e=>{e.preventDefault();let note=$('snInput').value.trim().slice(0,500);
      let ok=await commit(ids,ctx=>{let first=null;ids.forEach(id=>{let x=ctx.get(id);x.fixed.forEach(m=>{if(m.place===place){if(note)m.tripNote=note;else delete m.tripNote;first=first||[x,m]}})});if(!first)fail('С этой точки уже всё снято');ctx.log(first[0],'комментарий к точке',0,place,actorName(first[1].person),note||'удалён')},note?'Комментарий сохранён':'Комментарий удалён');if(ok)hide()}});
  document.querySelectorAll('[data-trip-text]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();let g=groups.find(z=>z.trip===btn.dataset.tripText);if(!g)return;let arr=db.items.flatMap(x=>moveRows(x,'out').filter(m=>(m.tripId||m.id)===g.trip).map(m=>({x,m})));shareText('Список выезда',rowsText(g.place+(g.td?'\nДемонтаж: '+fmtDT(g.td):'')+(tripNoteOf(arr.map(e=>e.m))?'\nКомментарий: '+tripNoteOf(arr.map(e=>e.m)):''),mergeRows(arr)),true)});
  document.querySelectorAll('[data-transfer-trip]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();transferModal({kind:'trip',key:btn.dataset.transferTrip})});
  document.querySelectorAll('[data-transfer-station]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();transferModal({kind:'station',key:btn.dataset.transferStation})});
  document.querySelectorAll('[data-trip-add]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();let t=btn.dataset.tripAdd,m=db.items.flatMap(x=>moveRows(x,'out')).find(m=>(m.tripId||m.id)===t);if(m)startAdd({kind:'trip',key:t,place:m.place,person:m.person})});
  document.querySelectorAll('[data-fixed-add]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();let p=btn.dataset.fixedAdd;startAdd({kind:'station',key:p,place:p})});
  document.querySelectorAll('[data-trip-return]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();returnModal(btn.dataset.tripReturn)});

  document.querySelectorAll('[data-fixed-return]').forEach(btn=>btn.onclick=ev=>{ev.preventDefault();ev.stopPropagation();let place=btn.dataset.fixedReturn,ids=db.items.filter(x=>x.fixed.some(m=>m.place===place)).map(x=>x.id),count=db.items.reduce((n,x)=>n+x.fixed.filter(m=>m.place===place).length,0);if(!ids.length)return;
    if(!confirm('Снять со стационарной точки «'+place+'» всё оборудование ('+count+' '+plural(count,'запись','записи','записей')+')?'))return;
    commit(ids,ctx=>{let n=0;ids.forEach(id=>{let x=ctx.get(id);x.fixed=x.fixed.filter(m=>{if(m.place===place){ctx.log(x,'снято со стационара',m.qty,m.place,m.person);n++;return false}return true})});if(!n)fail('С этой точки уже всё снято')},'Всё оборудование снято с точки',{undo:true})});

  // Действия над строкой позиции: количество берётся из всех записей этой позиции в выезде/на точке.
  let inTrip=(m,g)=>m.type==='out'&&(m.tripId||m.id)===g,atPoint=(m,g)=>m.place===g;
  document.querySelectorAll('[data-partial]').forEach(btn=>btn.onclick=()=>{let id=+btn.dataset.partial,g=btn.dataset.grp,x=db.items.find(z=>z.id===id),total=x?moveRows(x,'out').filter(m=>inTrip(m,g)).reduce((n,m)=>n+m.qty,0):0;if(!total)return;
    qtyModal({title:'Частичный возврат',info:esc(x.name)+' · на выезде '+total+' '+esc(x.unit),label:'Вернулось на базу',max:total,value:1,button:'Принять'},n=>commit([id],ctx=>{let it=ctx.get(id),r=takeFrom(it.moves,m=>inTrip(m,g),n);it.moves=it.moves.filter(m=>m.qty>0);ctx.log(it,'частичный возврат',n,r.place,actorName(r.person))},'Возврат записан',{undo:true}))});
  document.querySelectorAll('[data-fault]').forEach(btn=>btn.onclick=()=>{let id=+btn.dataset.fault,g=btn.dataset.grp,x=db.items.find(z=>z.id===id),total=x?moveRows(x,'out').filter(m=>inTrip(m,g)).reduce((n,m)=>n+m.qty,0):0;if(!total)return;
    qtyModal({title:'Отметить неисправность',info:esc(x.name)+' · на выезде '+total+' '+esc(x.unit),label:'Количество',max:total,value:1,button:'Сохранить',note:true},(n,note)=>commit([id],ctx=>{let it=ctx.get(id),r=takeFrom(it.moves,m=>inTrip(m,g),n);it.moves=it.moves.filter(m=>m.qty>0);it.moves.push({id:uid(),type:'repair',place:r.place,qty:n,person:r.person,note,at:new Date().toISOString()});ctx.log(it,'неисправность',n,r.place,actorName(r.person),note)},'Отмечено как неисправное',{undo:true}))});
  document.querySelectorAll('[data-remove-fixed]').forEach(btn=>btn.onclick=()=>{let id=+btn.dataset.removeFixed,g=btn.dataset.grp,x=db.items.find(z=>z.id===id),total=x?x.fixed.filter(m=>atPoint(m,g)).reduce((n,m)=>n+m.qty,0):0;if(!total)return;
    qtyModal({title:'Снять со стационара',info:esc(x.name)+' · '+esc(g)+' · '+total+' '+esc(x.unit),label:'Количество',max:total,value:total,button:'Снять'},n=>commit([id],ctx=>{let it=ctx.get(id),r=takeFrom(it.fixed,m=>atPoint(m,g),n);it.fixed=it.fixed.filter(m=>m.qty>0);ctx.log(it,'снято со стационара',n,r.place,actorName(r.person))},'Снято со стационарной точки',{undo:true}))});
}

/* ---------- venues (точки монтажа) ---------- */
// Постоянные площадки: адрес, несколько подключений (свободный текст + расстояние), сколько капп нужно, описание.
// Старый формат (connection + distance числом) читается как одно подключение.
function venueConns(v){
  if(Array.isArray(v.connections))return v.connections.map(c=>({text:String(c.text||''),distance:String(c.distance??'')})).filter(c=>c.text||c.distance);
  let d=v.distance===''||v.distance==null?'':String(v.distance).replace('.',',');
  return v.connection||d?[{text:v.connection||'',distance:d&&/^[\d.,]+$/.test(d)?d+' м':d}]:[];
}
const distText=d=>{d=String(d||'').trim();return /^[\d.,]+$/.test(d)?d+' м':d};
const venueById=id=>(db.venues||[]).find(v=>v.id===id);
const venueFor=moves=>{let id=(moves.find(m=>m.venueId)||{}).venueId;return (id&&venueById(id))||(db.venues||[]).find(v=>v.name===(moves[0]||{}).place)||null};
const venueLine=v=>[v.address?esc(v.address):'',venueConns(v).map(c=>esc(c.text||'подключение')+(c.distance?' — '+esc(distText(c.distance)):'')).join('; '),v.kappas!==''&&v.kappas!=null?'капп: '+esc(v.kappas):''].filter(Boolean).join(' · ');
function renderVenues(q){
  let list=[...(db.venues||[])].filter(v=>[v.name,v.address,venueConns(v).map(c=>c.text+' '+c.distance).join(' '),v.note,venueContacts(v).map(c=>c.name+' '+c.phone).join(' ')].join(' ').toLowerCase().includes(q)).sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru'));
  let active=new Map;db.items.forEach(x=>moveRows(x,'out').forEach(m=>{let v=m.venueId||((db.venues||[]).find(z=>z.name===m.place)||{}).id;if(v){if(!active.has(v))active.set(v,new Set);active.get(v).add(m.tripId||m.id)}}));
  $('content').innerHTML=list.length?list.map(v=>{let cs=venueConns(v);return '<section class="outcard venue"><div class="vhead"><div><div class="outtitle">'+esc(v.name)+'</div>'+(v.address?'<div class="outmeta">'+esc(v.address)+'</div>':'')+'</div><button class="action" data-venue-edit="'+esc(v.id)+'">Изменить</button></div>'
    +'<div class="vconns"><div class="vlabel">Подключения</div>'+(cs.length?cs.map(c=>'<div class="vconn"><span>'+esc(c.text||'—')+'</span><span class="vcr"><b>'+esc(distText(c.distance)||'')+'</b><button type="button" class="calcbtn" data-calc-len="'+esc(firstLen(c.distance))+'" data-calc-title="'+esc(v.name+(c.text?' · '+c.text:''))+'" aria-label="Рассчитать кабель">⚡</button></span></div>').join(''):'<div class="vconn"><span>—</span></div>')+'</div>'
    +'<div class="vgrid one"><div><span>Капп нужно</span><b>'+(v.kappas===''||v.kappas==null?'—':esc(v.kappas))+'</b></div></div>'
    +(venueContacts(v).length?'<div class="vconns"><div class="vlabel">Контакты</div>'+venueContacts(v).map(contactHtml).join('')+'</div>':'')
    +(v.note?'<div class="vnote">'+esc(v.note)+'</div>':'')+'<div class="vfoot">'+(v.address?'<a href="https://2gis.kz/search/'+encodeURIComponent(v.address)+'" target="_blank" rel="noopener">Открыть в 2ГИС</a>':'<span></span>')+(active.get(v.id)?'<span class="vbusy">Сейчас здесь выезд: '+active.get(v.id).size+'</span>':'')+'</div></section>'}).join(''):'<div class="empty">'+(q?'Точка не найдена':'Точек пока нет. Нажмите «＋ Новая точка», чтобы добавить площадку с адресом и подключениями.')+'</div>';
  document.querySelectorAll('[data-venue-edit]').forEach(b=>b.onclick=()=>venueModal(b.dataset.venueEdit));
  document.querySelectorAll('[data-calc-len]').forEach(b=>b.onclick=()=>calcModal({len:b.dataset.calcLen,title:b.dataset.calcTitle}));
}
function venueModal(id){
  let v=id?venueById(id):null,cs=v?venueConns(v):[];if(!cs.length)cs=[{text:'',distance:''}];
  let ct=v?venueContacts(v):[];if(!ct.length)ct=[{name:'',phone:''}];
  let ctRow=c=>'<div class="connrow ctrow"><input class="ctName" maxlength="120" placeholder="Кто: технарь площадки Ержан" value="'+esc(c.name)+'"><input class="ctPhone" type="tel" inputmode="tel" maxlength="40" placeholder="Телефон, напр. +7 701 123 45 67" value="'+esc(c.phone)+'"><button type="button" class="connDel" aria-label="Убрать контакт">×</button></div>';
  let connRow=c=>'<div class="connrow"><input class="connText" maxlength="200" placeholder="Например: сцена, ГРЩ — наконечники" value="'+esc(c.text)+'"><input class="connDist" maxlength="60" placeholder="Расстояние, напр. 40–80 м" value="'+esc(c.distance)+'"><button type="button" class="connDel" aria-label="Убрать подключение">×</button></div>';
  show('<button class="x" id="close">×</button><h2>'+(v?'Изменить точку':'Новая точка')+'</h2><p>Площадка, куда часто ездим: её можно будет выбрать при оформлении выезда.</p><form id="venueForm"><div class="field"><label>Название</label><input name="name" required maxlength="120" value="'+esc(v?.name||'')+'" placeholder="Например: Rixos Almaty"></div><div class="field"><label>Адрес</label><input name="address" maxlength="200" value="'+esc(v?.address||'')+'" placeholder="Город, улица, дом"></div><div class="field"><label>Подключения</label><div id="connList">'+cs.map(connRow).join('')+'</div><button type="button" class="action small" id="connAdd">＋ Добавить подключение</button></div><div class="field"><label>Контакты на площадке</label><div id="ctList">'+ct.map(ctRow).join('')+'</div><button type="button" class="action small" id="ctAdd">＋ Добавить контакт</button></div><div class="field"><label>Сколько капп нужно</label><input name="kappas" maxlength="60" value="'+esc(v?.kappas??'')+'" placeholder="Например: 20 или 16–20"></div><div class="field"><label>Описание</label><textarea name="note" rows="3" maxlength="1000" placeholder="Заезд, где ключи, особенности площадки">'+esc(v?.note||'')+'</textarea></div><div class="foot">'+(v&&store.isAdmin?'<button class="action danger" type="button" id="venueDel">Удалить</button>':'')+'<button class="action" type="button" id="cancel">Отмена</button><button class="action primary" id="venueSave">Сохранить</button></div></form>');
  let bindDel=()=>document.querySelectorAll('.connDel').forEach(b=>b.onclick=()=>{let box=b.closest('#ctList,#connList'),rows=box.querySelectorAll('.connrow');if(rows.length>1)b.closest('.connrow').remove();else{b.closest('.connrow').querySelectorAll('input').forEach(i=>i.value='')}});
  bindDel();$('connAdd').onclick=()=>{$('connList').insertAdjacentHTML('beforeend',connRow({text:'',distance:''}));bindDel();let rows=document.querySelectorAll('.connText');rows[rows.length-1].focus()};
  $('ctAdd').onclick=()=>{$('ctList').insertAdjacentHTML('beforeend',ctRow({name:'',phone:''}));bindDel();let rows=document.querySelectorAll('.ctName');rows[rows.length-1].focus()};
  $('venueForm').onsubmit=async e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target)),name=d.name.trim();if(!name)return toast('Укажите название');
    let connections=[...document.querySelectorAll('#connList .connrow')].map(r=>({text:r.querySelector('.connText').value.trim(),distance:r.querySelector('.connDist').value.trim()})).filter(c=>c.text||c.distance);
    let contacts=[...document.querySelectorAll('#ctList .connrow')].map(r=>({name:r.querySelector('.ctName').value.trim(),phone:r.querySelector('.ctPhone').value.trim()})).filter(c=>c.name||c.phone);
    let nv={id:v?.id||'v-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7),name,address:d.address.trim(),connections,contacts,kappas:d.kappas.trim(),note:d.note.trim(),updatedBy:store.user?staffName(store.user.email):'',updatedAt:new Date().toISOString()};
    $('venueSave').disabled=true;try{await api().saveVenue(nv);hide();toast('Точка сохранена')}catch(err){console.error(err);toast(errText(err))}finally{if($('venueSave'))$('venueSave').disabled=false}};
  if($('venueDel'))$('venueDel').onclick=async()=>{if(!confirm('Удалить точку «'+v.name+'»? Выезды на неё останутся.'))return;try{await api().deleteVenue(v.id);hide();toast('Точка удалена')}catch(err){console.error(err);toast(errText(err))}};
}

/* ---------- item card: where is it now + its history ---------- */
const fmtDay=iso=>{let d=new Date(iso);return isNaN(d)?'':d.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'})};
async function itemInfo(id){
  let x=db.items.find(a=>a.id===id);if(!x)return;
  let line=(place,qty,meta)=>'<div class="wherow"><span><b>'+esc(place)+'</b>'+(meta?'<small>'+meta+'</small>':'')+'</span><span class="whq">'+qty+' '+esc(x.unit)+'</span></div>';
  let outs=moveRows(x,'out'),reps=moveRows(x,'repair'),avail=available(x);
  let sec=(title,html)=>html?'<div class="infosec"><div class="infoh">'+title+'</div>'+html+'</div>':'';
  let body=sec('На складе',avail?line('База',avail,''):'')
    +sec('На выезде',outs.map(m=>line(m.place||'—',m.qty,[m.person?'оформил: '+esc(m.person):'',m.at?'с '+fmtDay(m.at):'',m.teardownAt?'демонтаж '+esc(fmtDT(m.teardownAt)):''].filter(Boolean).join(' · ')+(isOverdue(m.teardownAt)?' · <span class="latetxt">просрочено</span>':''))).join(''))
    +sec('Стационар',x.fixed.map(m=>line(m.place||'—',m.qty,[m.person?'оформил: '+esc(m.person):'',m.at?'с '+fmtDay(m.at):''].filter(Boolean).join(' · '))).join(''))
    +sec('В ремонте',reps.map(m=>line(m.place||'—',m.qty,[m.note?esc(m.note):'',m.at?'с '+fmtDay(m.at):''].filter(Boolean).join(' · '))).join(''));
  show('<button class="x" id="close">×</button><h2>'+esc(x.name)+'</h2><p>'+(x.size?esc(x.size)+' · ':'')+'всего '+x.qty+' '+esc(x.unit)+', на складе '+avail+(x.note?'<br>'+esc(x.note):'')+'</p>'+body+checksSection(x)+'<div class="infosec"><div class="infoh">История</div><div id="itemHist"><div class="hint">Загрузка…</div></div></div><div class="foot"><button class="action" id="cancel">Закрыть</button></div>');
  if($('checkAdd'))$('checkAdd').onclick=()=>checkModal(id);
  let evs;try{evs=store.mode==='cloud'?await store.cloud.loadItemEvents(id):db.events.filter(e=>e.itemId===id||(!e.itemId&&e.name===x.name)).slice(0,60)}catch(err){console.error(err);evs=null}
  let el=$('itemHist');if(!el)return;
  el.innerHTML=evs===null?'<div class="hint">Не удалось загрузить историю</div>':evs.length?evs.map(e=>'<div class="histrow"><b>'+esc(e.action)+'</b> · '+esc(e.qty)+(e.place?' · '+esc(e.place):'')+'<small>'+esc(fmtTime(e))+(e.person?' · '+esc(e.person):'')+(e.note?' · '+esc(e.note):'')+'</small></div>').join(''):'<div class="hint">Записей пока нет</div>';
}

/* ---------- merged rows & taking quantity across records ---------- */
// После довоза одна позиция лежит в выезде несколькими записями — показываем одной строкой с общей суммой.
function mergeRows(arr){let m=new Map;arr.forEach(e=>{if(!m.has(e.x.id))m.set(e.x.id,{x:e.x,qty:0});m.get(e.x.id).qty+=e.m.qty});return [...m.values()]}
// Списать n штук из подходящих записей по порядку; если стало меньше, чем просили, — отменить всё.
function takeFrom(list,match,n){let left=n,first=null;list.forEach(m=>{if(left>0&&m.qty>0&&match(m)){first=first||m;let k=Math.min(left,m.qty);m.qty-=k;left-=k}});if(!first)stale();if(left>0)fail('Осталось меньше, чем указано — обновите экран');return {place:first.place||'',person:first.person||''}}

/* ---------- return with checklist (сверка) ---------- */
// Возврат по галочкам: возвращается только отмеченное, остальное остаётся на точке — видно, что потерялось.
const actorName=fallback=>store.user?staffName(store.user.email):(fallback||'');
function returnModal(trip){
  let rows=db.items.map(x=>({x,ms:moveRows(x,'out').filter(m=>(m.tripId||m.id)===trip)})).filter(r=>r.ms.length).map(r=>({x:r.x,qty:r.ms.reduce((n,m)=>n+m.qty,0),person:r.ms[0].person,place:r.ms[0].place}));
  if(!rows.length)return;let place=rows[0].place;
  show('<button class="x" id="close">×</button><h2>Сверка возврата</h2><p>«'+esc(place)+'»: отметьте, что приехало на базу. Неотмеченное останется на точке.</p><div class="checklist">'+rows.map(r=>'<div class="chkrow"><label><input type="checkbox" data-ret="'+r.x.id+'"><span><b>'+esc(r.x.name)+'</b>'+(r.x.size?'<small>'+esc(r.x.size)+'</small>':'')+'</span></label><span class="chkqty"><input type="number" inputmode="numeric" min="1" max="'+r.qty+'" value="'+r.qty+'" data-retq="'+r.x.id+'"><small>из '+r.qty+' '+esc(r.x.unit)+'</small></span></div>').join('')+'</div><div class="retsum" id="retSum"></div><div class="foot"><button class="action" type="button" id="retAll">Отметить всё</button><button class="action primary" type="button" id="retSave">Вернуть отмеченное</button></div>');
  let cbs=[...document.querySelectorAll('[data-ret]')],qs=id=>document.querySelector('[data-retq="'+id+'"]');
  let sum=()=>{let on=cbs.filter(c=>c.checked).length;$('retSum').textContent=on?'Отмечено '+on+' из '+rows.length:'Ничего не отмечено';$('retAll').textContent=on===rows.length?'Снять всё':'Отметить всё'};
  cbs.forEach(c=>c.onchange=sum);document.querySelectorAll('[data-retq]').forEach(i=>{clearOnFocus(i);i.addEventListener('input',()=>{let c=document.querySelector('[data-ret="'+i.dataset.retq+'"]');if(+i.value>0)c.checked=true;sum()})});
  $('retAll').onclick=()=>{let all=cbs.every(c=>c.checked);cbs.forEach(c=>c.checked=!all);sum()};sum();
  $('retSave').onclick=async()=>{
    let sel=rows.map(r=>({id:r.x.id,name:r.x.name,unit:r.x.unit,max:r.qty,person:r.person,on:document.querySelector('[data-ret="'+r.x.id+'"]').checked,n:readQty(qs(r.x.id).value,r.qty)}));
    let picked=sel.filter(s=>s.on);if(!picked.length)return toast('Отметьте, что вернулось на базу');
    let bad=picked.find(s=>!s.n);if(bad)return toast('«'+bad.name+'»: укажите количество от 1 до '+bad.max);
    let missing=sel.filter(s=>!s.on).map(s=>s.name+' — '+s.max+' '+s.unit).concat(picked.filter(s=>s.n<s.max).map(s=>s.name+' — '+(s.max-s.n)+' '+s.unit));
    if(missing.length&&!confirm('Не вернулось и останется на точке «'+place+'»:\n\n'+missing.join('\n')+'\n\nПродолжить?'))return;
    $('retSave').disabled=true;
    let ok=await commit(picked.map(s=>s.id),ctx=>{picked.forEach(s=>{let x=ctx.get(s.id),left=s.n;x.moves.forEach(m=>{if(left>0&&m.type==='out'&&(m.tripId||m.id)===trip){let k=Math.min(left,m.qty);m.qty-=k;left-=k}});if(left>0)fail('«'+x.name+'»: на точке уже меньше, чем отмечено — обновите экран');x.moves=x.moves.filter(m=>m.qty>0);ctx.log(x,'возврат на базу',s.n,place,actorName(s.person))})},missing.length?'Отмеченное возвращено, остальное осталось на точке':'Выезд закрыт — всё на базе',{undo:true});
    if($('retSave'))$('retSave').disabled=false;if(ok)hide()};
}

/* ---------- перевозка с точки на точку ---------- */
// Оборудование уезжает с выезда/стационара сразу на другой выезд, стационар или новую точку — минуя склад.
// Ответственным за точку назначения (кто оформлял тот выезд) приходит уведомление.
function tripInfo(key){let ms=db.items.flatMap(x=>moveRows(x,'out')).filter(m=>(m.tripId||m.id)===key);if(!ms.length)return null;let m=ms.find(z=>z.byEmail)||ms[0];
  return {tripId:key,place:m.place||'точка',person:m.person||'',venueId:(ms.find(z=>z.venueId)||{}).venueId||'',teardownAt:tripTeardown(ms)||'',tripNote:tripNoteOf(ms),emails:[...new Set(ms.map(z=>String(z.byEmail||'').toLowerCase()).filter(Boolean))]}}
function transferModal(src){
  let fromTrip=src.kind==='trip',match=m=>fromTrip?m.type==='out'&&(m.tripId||m.id)===src.key:m.place===src.key;
  let rows=db.items.map(x=>({x,qty:(fromTrip?moveRows(x,'out'):x.fixed).filter(match).reduce((n,m)=>n+m.qty,0)})).filter(r=>r.qty>0);if(!rows.length)return;
  let fromName=fromTrip?(tripInfo(src.key)||{}).place||'точка':src.key;
  let trips=new Map;db.items.forEach(x=>moveRows(x,'out').forEach(m=>{let k=m.tripId||m.id;if(!(fromTrip&&k===src.key)&&!trips.has(k))trips.set(k,tripInfo(k))}));
  let stations=[...new Set(db.items.flatMap(x=>x.fixed.map(m=>m.place)).filter(p=>p&&!(!fromTrip&&p===src.key)))];
  let venues=(db.venues||[]).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru'));
  let opt=(v,l)=>'<option value="'+esc(v)+'">'+esc(l)+'</option>';
  show('<button class="x" id="close">×</button><h2>Перевезти с «'+esc(fromName)+'»</h2><p>Отметьте, что увозите, и куда. На склад оборудование не заходит.</p>'
    +'<div class="checklist">'+rows.map(r=>'<div class="chkrow"><label><input type="checkbox" data-tr="'+r.x.id+'"><span><b>'+esc(r.x.name)+'</b>'+(r.x.size?'<small>'+esc(r.x.size)+'</small>':'')+'</span></label><span class="chkqty"><input type="number" inputmode="numeric" min="1" max="'+r.qty+'" value="'+r.qty+'" data-trq="'+r.x.id+'"><small>из '+r.qty+' '+esc(r.x.unit)+'</small></span></div>').join('')+'</div>'
    +'<div class="field"><label>Куда</label><select id="trTo"><option value="">Выберите точку</option>'
    +(trips.size?'<optgroup label="На другой выезд">'+[...trips].map(([k,t])=>opt('trip:'+k,t.place+(t.person?' · '+t.person:'')+(t.teardownAt?' · демонтаж '+fmtDT(t.teardownAt):''))).join('')+'</optgroup>':'')
    +(stations.length?'<optgroup label="На стационар">'+stations.map(p=>opt('station:'+p,p)).join('')+'</optgroup>':'')
    +'<optgroup label="Новая точка">'+venues.map(v=>opt('venue:'+v.id,'Новый выезд: '+v.name)).join('')+'<option value="__new">＋ Новый выезд на другую точку…</option><option value="__station">＋ Новая стационарная точка…</option></optgroup></select></div>'
    +'<div class="field" id="trNameF" style="display:none"><label>Название точки</label><input id="trName" maxlength="120" placeholder="Введите название"></div>'
    +'<div class="field" id="trTdF" style="display:none"><label>Демонтаж закончится</label><input type="datetime-local" id="trTd"><div class="hint">Через 12 часов после этого времени, если выезд не вернут, придёт напоминание</div></div>'
    +'<div class="retsum" id="trSum"></div><div class="foot"><button class="action" type="button" id="cancel">Отмена</button><button class="action primary" type="button" id="trSave">Перевезти</button></div>');
  let cbs=[...document.querySelectorAll('[data-tr]')],sel=$('trTo');
  let sum=()=>{let on=cbs.filter(c=>c.checked).length;$('trSum').textContent=on?'Отмечено '+on+' из '+rows.length:'Ничего не отмечено'};
  cbs.forEach(c=>c.onchange=sum);document.querySelectorAll('[data-trq]').forEach(i=>{clearOnFocus(i);i.addEventListener('input',()=>{if(+i.value>0)document.querySelector('[data-tr="'+i.dataset.trq+'"]').checked=true;sum()})});
  sel.onchange=()=>{let v=sel.value,isNew=v==='__new'||v==='__station',newTrip=v==='__new'||v.startsWith('venue:');$('trNameF').style.display=isNew?'':'none';$('trTdF').style.display=newTrip?'':'none'};sum();
  $('trSave').onclick=async()=>{
    let picked=rows.map(r=>({id:r.x.id,name:r.x.name,unit:r.x.unit,max:r.qty,on:document.querySelector('[data-tr="'+r.x.id+'"]').checked,n:readQty(document.querySelector('[data-trq="'+r.x.id+'"]').value,r.qty)})).filter(p=>p.on);
    if(!picked.length)return toast('Отметьте, что перевозите');let bad=picked.find(p=>!p.n);if(bad)return toast('«'+bad.name+'»: укажите количество от 1 до '+bad.max);
    let v=sel.value;if(!v)return toast('Выберите, куда везти');
    let who=actorName(''),me=String(store.user?.email||'').toLowerCase(),dest;
    if(v.startsWith('trip:')){let t=trips.get(v.slice(5));if(!t)return toast('Этот выезд уже закрыт');dest={kind:'trip',...t}}
    else if(v.startsWith('station:'))dest={kind:'station',place:v.slice(8),emails:[],note:tripNoteOf(db.items.flatMap(x=>x.fixed.filter(m=>m.place===v.slice(8))))};
    else{let venue=v.startsWith('venue:')?venueById(v.slice(6)):null,name=venue?venue.name:$('trName').value.trim();if(!name)return toast('Укажите название точки');
      if(v==='__station')dest={kind:'station',place:name,emails:[]};
      else{let td=new Date($('trTd').value||'');if(isNaN(td))return toast('Укажите, когда закончится демонтаж');
        dest={kind:'trip',tripId:'ВЫЕЗД-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),place:name,person:who,venueId:venue?venue.id:'',teardownAt:td.toISOString(),emails:me?[me]:[],isNew:true}}}
    if(dest.place===fromName&&dest.kind===src.kind&&!dest.isNew)return toast('Это та же точка');
    $('trSave').disabled=true;
    let route='«'+fromName+'» → «'+dest.place+'»';
    let ok=await commit(picked.map(p=>p.id),ctx=>{picked.forEach(p=>{let x=ctx.get(p.id),list=fromTrip?x.moves:x.fixed;
        takeFrom(list.filter(match),()=>true,p.n);if(fromTrip)x.moves=x.moves.filter(m=>m.qty>0);else x.fixed=x.fixed.filter(m=>m.qty>0);
        let at=new Date().toISOString();
        if(dest.kind==='trip'){let mv={id:uid(),type:'out',tripId:dest.tripId,place:dest.place,qty:p.n,person:dest.person||who,at,from:fromName};if(dest.venueId)mv.venueId=dest.venueId;if(dest.teardownAt)mv.teardownAt=dest.teardownAt;if(dest.tripNote)mv.tripNote=dest.tripNote;let em=dest.emails[0]||me;if(em)mv.byEmail=em;x.moves.push(mv)}
        else{let fm={id:uid(),type:'fixed',place:dest.place,qty:p.n,person:who,at,from:fromName};if(dest.note)fm.tripNote=dest.note;x.fixed.push(fm)}
        ctx.log(x,'перевезено',p.n,dest.place,who,'с «'+fromName+'»')});
      if(dest.kind==='trip'&&dest.isNew)ctx.addPoint(dest.place)},'Перевезено: '+route,{undo:true});
    if($('trSave'))$('trSave').disabled=false;if(!ok)return;
    hide();
    // Уведомление тем, кто отвечает за точку назначения (себе не шлём).
    let to=(dest.emails||[]).filter(e=>e&&e!==me);
    if(to.length)api().sendNotice({to,kind:'transfer',title:'Вам везут оборудование',body:'С «'+fromName+'» на «'+dest.place+'»'+(who?' ('+who+')':'')+':'+String.fromCharCode(10)+picked.map(p=>'• '+p.name+' × '+p.n+' '+p.unit).join(String.fromCharCode(10)),createdBy:me,createdAt:new Date().toISOString(),pushPending:true}).catch(err=>{console.error(err);toast('Перевезено, но уведомление не отправилось')});
    screen=dest.kind==='trip'?'На выезде':'Стационар';render()};
}

/* ---------- reorder (pointer events: mouse and touch) ---------- */
function moveItem(from,to){
  if(adminOnly())return;
  let source=db.items.find(x=>x.id===from),target=db.items.find(x=>x.id===to);if(!source||!target||source===target||source.cat!==target.cat)return;
  let ordered=orderedCategory(source.cat,db.items),fi=ordered.indexOf(source),ti=ordered.indexOf(target);ordered.splice(fi,1);ordered.splice(ti,0,source);
  api().reorder(source.cat,ordered.map(x=>x.id)).catch(err=>{console.error(err);toast(errText(err))});
}
function bindReorder(){document.querySelectorAll('.drag-handle').forEach(h=>{h.onpointerdown=e=>{if(e.button>0)return;e.preventDefault();let row=h.closest('.stock-row'),from=+row.dataset.itemId,cat=row.closest('.category'),over=null;row.classList.add('dragging');try{h.setPointerCapture(e.pointerId)}catch(err){}
  let clear=()=>cat.querySelectorAll('.drag-over').forEach(r=>r.classList.remove('drag-over'));
  h.onpointermove=ev=>{let el=document.elementFromPoint(ev.clientX,ev.clientY),r=el&&el.closest('.stock-row');clear();over=r&&cat.contains(r)&&r!==row?r:null;if(over)over.classList.add('drag-over')};
  let finish=ok=>{h.onpointermove=h.onpointerup=h.onpointercancel=null;row.classList.remove('dragging');clear();if(ok&&over)moveItem(from,+over.dataset.itemId)};
  h.onpointerup=()=>finish(true);h.onpointercancel=()=>finish(false)}})}

// Категории: тянуть за ☰ в заголовке (только админ, не во время поиска).
function bindCatReorder(){document.querySelectorAll('.cat-handle').forEach(h=>{h.onclick=e=>e.stopPropagation();h.onpointerdown=e=>{if(e.button>0)return;e.preventDefault();e.stopPropagation();let sec=h.closest('.category'),from=h.closest('[data-cat]').dataset.cat,over=null,before=false;sec.classList.add('dragging');try{h.setPointerCapture(e.pointerId)}catch(err){}
  let list=sec.parentElement,clear=()=>list.querySelectorAll('.cat-over-top,.cat-over-bottom').forEach(r=>r.classList.remove('cat-over-top','cat-over-bottom'));
  h.onpointermove=ev=>{let el=document.elementFromPoint(ev.clientX,ev.clientY),r=el&&el.closest('.category');clear();over=r&&list.contains(r)&&r!==sec?r:null;if(over){let b=over.getBoundingClientRect();before=ev.clientY<b.top+b.height/2;over.classList.add(before?'cat-over-top':'cat-over-bottom')}};
  let finish=ok=>{h.onpointermove=h.onpointerup=h.onpointercancel=null;sec.classList.remove('dragging');clear();if(!ok||!over)return;
    let order=allCats().filter(c=>c!==from),to=over.querySelector('[data-cat]').dataset.cat,i=order.indexOf(to)+(before?0:1);order.splice(i,0,from);
    api().saveCatOrder(order).catch(err=>{console.error(err);toast(errText(err))})};
  h.onpointerup=()=>finish(true);h.onpointercancel=()=>finish(false)}})}

/* ---------- picking quantities ---------- */
// Нажали на поле: 0 исчезает (сразу пишем 5, а не 05/50), другое число выделяется целиком.
function clearOnFocus(inp){inp.addEventListener('focus',()=>{if(inp.value==='0')inp.value='';else setTimeout(()=>{try{inp.select()}catch(err){}},0)})}
function updateIssuebar(){let n=Object.values(drafts).filter(v=>v>0).length;document.querySelectorAll('.stock-row').forEach(r=>r.classList.toggle('picked',(drafts[r.dataset.itemId]||0)>0));$('issuebar').classList.toggle('show',screen==='Склад'&&n>0);$('pickedCount').textContent=`Выбрано позиций: ${n}`;$('issueButton').textContent=addTarget?'Добавить →':'Далее →'}
function bindAdjust(){
  document.querySelectorAll('[data-num]').forEach(inp=>{
    inp.oninput=()=>{let x=db.items.find(a=>a.id==inp.dataset.num);drafts[x.id]=Math.min(available(x),Math.max(0,Math.floor(+inp.value)||0));updateIssuebar()};
    inp.onchange=()=>{let x=db.items.find(a=>a.id==inp.dataset.num);if(Number(inp.value)>available(x))toast('Доступно только '+available(x)+' '+x.unit);inp.value=drafts[x.id]||0};
    clearOnFocus(inp);inp.addEventListener('blur',()=>{if(inp.value==='')inp.value=drafts[inp.dataset.num]||0});
  });
  document.querySelectorAll('[data-minus]').forEach(b=>b.onclick=()=>draftChange(+b.dataset.minus,-1));
  document.querySelectorAll('[data-plus]').forEach(b=>b.onclick=()=>draftChange(+b.dataset.plus,1));
}
function draftChange(id,by){let x=db.items.find(a=>a.id===id);if(!x)return;let was=drafts[id]||0;drafts[id]=Math.max(0,Math.min(available(x),was+by));if(by>0&&drafts[id]===was)toast('Доступно только '+available(x)+' '+x.unit);let inp=document.querySelector('[data-num="'+id+'"]');if(inp)inp.value=drafts[id];updateIssuebar()}

/* ---------- item add / edit ---------- */
function itemModal(id){
  if(adminOnly())return;
  let x=id?db.items.find(a=>a.id===id):null,committed=x?committedQty(x):0,cats=allCats(),curCat=x?.cat||(opened.size===1?[...opened][0]:cats[0]);
  show(`<button class="x" id="close">×</button><h2>${x?'Изменить позицию':'Новая позиция'}</h2><p>Количество нельзя уменьшить ниже уже выданного, стационарного и неисправного оборудования (${committed} ${esc(x?.unit||'шт')} занято).</p><form id="form"><div class="field"><label>Название</label><input name="name" required maxlength="120" value="${esc(x?.name||'')}"></div><div class="grid"><div class="field"><label>Категория</label><select id="catSelect">${cats.map(c=>`<option value="${esc(c)}" ${c===curCat?'selected':''}>${esc(c)}</option>`).join('')}<option value="__new">＋ Новая категория…</option></select><input name="cat" id="catNew" maxlength="80" placeholder="Название категории" style="display:none;margin-top:6px"></div><div class="field"><label>Метраж / номер / описание</label><input name="size" maxlength="120" value="${esc(x?.size||'')}"></div></div><div class="grid"><div class="field"><label>Общее количество</label><input name="qty" type="number" inputmode="numeric" min="${committed}" step="1" required value="${x?.qty??1}"></div><div class="field"><label>Единица учёта</label><select name="unit">${['шт','компл','м'].map(u=>`<option ${x?.unit===u?'selected':''}>${u}</option>`).join('')}</select></div></div><div class="field"><label>Примечание</label><input name="note" maxlength="500" value="${esc(x?.note||'')}"></div><div class="field"><label>Проверка и ТО</label><select name="checkEvery">${[[3,'раз в 3 месяца'],[6,'раз в 6 месяцев'],[12,'раз в год'],[0,'не требуется']].map(([v,l])=>`<option value="${v}" ${(x?checkEvery(x):CHECK_DEFAULT)===v?'selected':''}>${l}</option>`).join('')}</select></div><div class="foot"><button class="action" type="button" id="cancel">Отмена</button><button class="action primary" id="itemSave">Сохранить</button></div></form>`);
  let catSel=$('catSelect'),catNew=$('catNew');
  catSel.onchange=()=>{let isNew=catSel.value==='__new';catNew.style.display=isNew?'':'none';catNew.required=isNew;if(isNew)catNew.focus()};
  $('form').onsubmit=async e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target)),cat=(catSel.value==='__new'?d.cat||'':catSel.value).trim(),name=d.name.trim(),qty=Number(d.qty);
    if(!name||!cat||!Number.isInteger(qty)||qty<0)return toast('Проверьте название, категорию и количество');
    let itemId=x?x.id:newItemId(),fields={name,cat,size:d.size.trim(),qty,unit:d.unit,note:d.note.trim(),checkEvery:+d.checkEvery};
    $('itemSave').disabled=true;
    let ok=await commit([itemId],ctx=>{let it;if(x){it=ctx.get(itemId);let min=committedQty(it);if(qty<min)fail('Количество не может быть меньше '+min+' — столько уже занято');Object.assign(it,fields)}else{it=normalizeItem({id:itemId,...fields,moves:[],fixed:[]});ctx.put(it)}ctx.log(it,x?'позиция изменена':'новая позиция',qty,'','')},'Изменения сохранены');
    if($('itemSave'))$('itemSave').disabled=false;if(ok)hide()};
}

/* ---------- проверки и ТО ---------- */
// x.checks: [{id,date:'YYYY-MM-DD',kind,ok,note,by}], новые сверху. x.checkEvery: раз в сколько месяцев (по умолчанию 6, 0 — не нужно).
// Поле checks не добавляем всем позициям заранее: сотрудники могут менять его только после обновления правил базы.
const CHECK_KINDS=['Осмотр','Замер изоляции','Проверка УЗО','Проверка заземления','Другое'];
const CHECK_DEFAULT=6,DAY=864e5;
const checksOf=x=>Array.isArray(x.checks)?x.checks:[];
const checkEvery=x=>x.checkEvery==null||x.checkEvery===''?CHECK_DEFAULT:+x.checkEvery;
const todayISO=()=>{let d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,10)};
const fmtDate=s=>{let m=String(s||'').match(/^(\d{4})-(\d\d)-(\d\d)/);return m?m[3]+'.'+m[2]+'.'+m[1]:''};
function checkState(x){
  let months=checkEvery(x);if(!months)return {state:'off'};
  let last=checksOf(x).map(c=>c.date).filter(Boolean).sort().pop();if(!last)return {state:'never'};
  let due=new Date(last+'T00:00:00');due.setMonth(due.getMonth()+months);let left=Math.ceil((due-Date.now())/DAY);
  return {state:left<0?'overdue':left<=30?'soon':'ok',last,due,left};
}
function checkBadge(x){let s=checkState(x);return s.state==='overdue'?'<span class="b r">ТО просрочено</span>':s.state==='soon'?'<span class="b">ТО через '+s.left+' дн.</span>':''}
function checksSection(x){
  let s=checkState(x),cs=checksOf(x),line;
  if(s.state==='off')line='Проверка не требуется';
  else if(s.state==='never')line='Ещё не проверялось · проверять раз в '+checkEvery(x)+' мес.';
  else line='Следующая до <b>'+s.due.toLocaleDateString('ru-RU')+'</b>'+(s.state==='overdue'?' · <span class="latetxt">просрочено на '+(-s.left)+' дн.</span>':s.state==='soon'?' · осталось '+s.left+' дн.':'');
  return '<div class="infosec"><div class="infoh">Проверки и ТО</div><div class="hint" style="margin-bottom:6px">'+line+'</div>'
    +cs.slice(0,5).map(c=>'<div class="histrow"><b>'+esc(c.kind)+'</b> · '+(c.ok?'исправно':'<span class="latetxt">есть замечания</span>')+'<small>'+fmtDate(c.date)+(c.by?' · '+esc(c.by):'')+(c.note?' · '+esc(c.note):'')+'</small></div>').join('')
    +'<button class="action small" type="button" id="checkAdd" style="margin-top:8px">＋ Отметить проверку</button></div>';
}
function checkModal(id){
  let x=db.items.find(a=>a.id===id);if(!x)return;
  show('<button class="x" id="close">×</button><h2>Проверка</h2><p>'+esc(x.name)+(x.size?' · '+esc(x.size):'')+'</p><form id="checkForm"><div class="grid"><div class="field"><label>Дата</label><input type="date" name="date" required value="'+todayISO()+'" max="'+todayISO()+'"></div><div class="field"><label>Что проверяли</label><select name="kind">'+CHECK_KINDS.map(k=>'<option>'+k+'</option>').join('')+'</select></div></div><div class="field"><label>Результат</label><div class="seg"><label><input type="radio" name="ok" value="1" checked><span>Исправно</span></label><label><input type="radio" name="ok" value="0"><span>Есть замечания</span></label></div></div><div class="field"><label>Заметка</label><textarea name="note" rows="2" maxlength="300" placeholder="Например: изоляция 500 МОм, какой номер щита"></textarea></div><div class="foot"><button class="action" type="button" id="cancel">Назад</button><button class="action primary" id="checkSave">Сохранить</button></div></form>');
  $('cancel').onclick=()=>itemInfo(id);
  $('checkForm').onsubmit=async e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target));if(!d.date)return toast('Укажите дату');let ok=d.ok==='1',by=actorName('');
    $('checkSave').disabled=true;
    let done=await commit([id],ctx=>{let it=ctx.get(id);it.checks=[{id:uid(),date:d.date,kind:d.kind,ok,note:d.note.trim(),by},...checksOf(it)].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,30);ctx.log(it,'проверка: '+d.kind.toLowerCase(),0,'',by,(ok?'исправно':'есть замечания')+(d.note.trim()?' · '+d.note.trim():''))},'Проверка записана');
    if($('checkSave'))$('checkSave').disabled=false;if(done)itemInfo(id)};
}
function checksOverview(){
  let rows=db.items.map(x=>({x,s:checkState(x)})),pick=st=>rows.filter(r=>r.s.state===st);
  let over=pick('overdue').sort((a,b)=>a.s.left-b.s.left),soon=pick('soon').sort((a,b)=>a.s.left-b.s.left),never=pick('never'),ok=pick('ok');
  let li=(r,meta)=>'<div class="wherow tap" data-ci="'+r.x.id+'"><span><b>'+esc(r.x.name)+'</b><small>'+(r.x.size?esc(r.x.size)+' · ':'')+meta+'</small></span><span class="chev">›</span></div>';
  let sec=(t,arr,f,cls)=>arr.length?'<div class="infosec"><div class="infoh '+(cls||'')+'">'+t+' · '+arr.length+'</div>'+arr.map(f).join('')+'</div>':'';
  show('<button class="x" id="close">×</button><h2>Проверки и ТО</h2><p>По умолчанию каждую позицию проверяют раз в '+CHECK_DEFAULT+' месяцев. Нажмите на позицию, чтобы отметить проверку.</p>'
    +(over.length||soon.length?'':'<div class="okbox">Просроченных проверок нет</div>')
    +sec('Просрочено',over,r=>li(r,'<span class="latetxt">на '+(-r.s.left)+' дн.</span> · последняя '+fmtDate(r.s.last)),'latetxt')
    +sec('В ближайшие 30 дней',soon,r=>li(r,'через '+r.s.left+' дн.'))
    +sec('Проверено',ok,r=>li(r,'до '+r.s.due.toLocaleDateString('ru-RU')))
    +(never.length?'<details class="infosec"><summary class="infoh">Ещё не проверялось · '+never.length+'</summary>'+never.map(r=>li(r,'нет записей')).join('')+'</details>':'')
    +'<div class="foot"><button class="action" id="cancel">Закрыть</button></div>');
  document.querySelectorAll('[data-ci]').forEach(el=>el.onclick=()=>itemInfo(+el.dataset.ci));
}
const checksDueCount=()=>db.items.filter(x=>checkState(x).state==='overdue').length;

/* ---------- калькулятор электрика ---------- */
// Считаем по нашим нормам: сколько кВт реально даём на кабель (ограничивает разъём/автомат, а не только нагрев).
// Нормы правит админ (meta/app.calcNorms), по умолчанию — со слов Алика.
const NORMS_DEFAULT=[{s:6,conn:'32 А',kw:18},{s:10,conn:'63 А',kw:30},{s:16,conn:'63 А',kw:50},{s:25,conn:'125 А',kw:80},{s:35,conn:'125 А',kw:100},{s:50,conn:'400 А',kw:140},{s:95,conn:'400 А',kw:180}];
const RHO=0.021; // медь, Ом·мм²/м с учётом нагрева
const calcNorms=()=>{let n=db.calcNorms;return Array.isArray(n)&&n.length?n.map(r=>({s:+r.s,conn:String(r.conn||''),kw:+r.kw})).filter(r=>r.s>0&&r.kw>0).sort((a,b)=>a.s-b.s):NORMS_DEFAULT};
const firstLen=s=>{let n=String(s||'').replace(',','.').match(/\d+(?:\.\d+)?/g);return n?Math.max(...n.map(Number)):''};
function calcModal(pre={}){
  let st={by:'p',val:'',len:'',cos:0.9};
  try{let o=JSON.parse(localStorage.getItem('sklad-calc')||'{}');['by','val','len','cos'].forEach(k=>{if(o[k]!=null)st[k]=o[k]})}catch(err){}
  if(pre.len)st.len=pre.len;
  let seg=(name,opts,cur)=>'<div class="seg">'+opts.map(([v,l])=>'<label><input type="radio" name="'+name+'" value="'+v+'"'+(String(cur)===String(v)?' checked':'')+'><span>'+l+'</span></label>').join('')+'</div>';
  show('<button class="x" id="close">×</button><h2>Калькулятор</h2><p>'+(pre.title?esc(pre.title)+' · ':'')+'какой кабель брать · 3 фазы, 380 В</p><form id="calc" onsubmit="return false">'
    +'<div class="field"><label>Нагрузка</label>'+seg('by',[['p','Мощность, кВт'],['i','Ток, А']],st.by)+'<input name="val" type="number" inputmode="decimal" step="any" min="0" placeholder="Например: 40" value="'+esc(st.val)+'" style="margin-top:8px"></div>'
    +'<div class="grid"><div class="field"><label>Длина линии, м</label><input name="len" type="number" inputmode="decimal" step="any" min="0" placeholder="Например: 50" value="'+esc(st.len)+'"></div><div class="field"><label>cos φ</label><input name="cos" type="number" inputmode="decimal" step="0.01" min="0.5" max="1" value="'+esc(st.cos)+'"></div></div>'
    +'<div id="calcOut" class="calcout"></div><div class="hint">Максимум по кабелю — наши нормы: сколько кВт реально даём на это сечение с этим разъёмом. Падение напряжения считается для медного кабеля, допустимо до 5%.</div>'
    +'<div class="foot">'+(store.isAdmin?'<button class="action" type="button" id="normsEdit" style="margin-right:auto">Нормы</button>':'')+'<button class="action" type="button" id="cancel">Закрыть</button></div></form>');
  if($('normsEdit'))$('normsEdit').onclick=()=>normsModal(pre);
  let f=$('calc'),out=$('calcOut');
  let upd=()=>{let d=Object.fromEntries(new FormData(f));Object.assign(st,d);try{localStorage.setItem('sklad-calc',JSON.stringify(st))}catch(err){}
    let v=parseFloat(String(d.val).replace(',','.')),L=parseFloat(String(d.len).replace(',','.'))||0,cos=Math.min(1,Math.max(.5,parseFloat(String(d.cos).replace(',','.'))||.9)),U=380,k3=Math.sqrt(3)*U*cos;
    if(!(v>0)){out.innerHTML='<div class="hint">Введите '+(d.by==='p'?'мощность':'ток')+'</div>';return}
    let P=d.by==='p'?v:k3*v/1000,I=d.by==='p'?v*1000/k3:v;
    let norms=calcNorms(),du=S=>L?Math.sqrt(3)*I*L*RHO*cos/S/U*100:0;
    let rows=norms.map(r=>{let load=P/r.kw,dd=du(r.s);return {...r,load,dd,ok:load<=1&&dd<=5}}),best=rows.find(r=>r.ok);
    let maxKw=norms[norms.length-1]?.kw||0;
    out.innerHTML='<div class="calcres"><div><span>Ток</span><b>'+I.toFixed(I<100?1:0)+' А</b></div><div><span>Мощность</span><b>'+P.toFixed(P<100?1:0)+' кВт</b></div><div class="'+(best?'good':'bad')+'"><span>Кабель</span><b>'+(best?best.s+' мм²':'—')+'</b></div></div>'
      +(best?'<div class="hint">'+best.s+' мм² · разъём '+esc(best.conn)+' · загрузка '+Math.round(best.load*100)+'% от нормы'+(L?' · падение '+best.dd.toFixed(1)+'%':'')+'</div>':'<div class="latewarn">'+(P>maxKw?'Больше '+maxKw+' кВт на одну линию — нужно несколько линий.':'На '+L+' м падение напряжения больше 5% на всех кабелях — нужна вторая линия или ближе подключение.')+'</div>')
      +'<table class="calctbl"><tr><th>Кабель</th><th>Разъём</th><th>Норма</th><th>Падение</th><th></th></tr>'+rows.map(r=>'<tr class="'+(best&&r.s===best.s?'best':'')+'"><td>'+r.s+' мм²</td><td>'+esc(r.conn)+'</td><td class="'+(r.load>1?'latetxt':'')+'">'+r.kw+' кВт</td><td class="'+(r.dd>5?'latetxt':'')+'">'+(L?r.dd.toFixed(1)+'%':'—')+'</td><td>'+(r.ok?(r.load>0.9?'<span class="warntxt">на пределе</span>':'✓'):r.load>1?'<span class="latetxt">мало</span>':'<span class="latetxt">длинно</span>')+'</td></tr>').join('')+'</table>'};
  f.oninput=upd;f.onchange=upd;upd();
}
function normsModal(pre){
  if(adminOnly())return;
  let row=r=>'<div class="normrow"><input class="nS" type="number" inputmode="decimal" step="any" min="0" placeholder="мм²" value="'+esc(r.s)+'"><input class="nC" maxlength="30" placeholder="разъём" value="'+esc(r.conn)+'"><input class="nK" type="number" inputmode="decimal" step="any" min="0" placeholder="кВт" value="'+esc(r.kw)+'"><button type="button" class="connDel" aria-label="Убрать">×</button></div>';
  show('<button class="x" id="close">×</button><h2>Нормы нагрузки</h2><p>Сколько кВт максимум даём на кабель. По этим цифрам калькулятор подбирает кабель у всех сотрудников.</p><div class="normhead"><span>Сечение, мм²</span><span>Разъём</span><span>Макс, кВт</span><span></span></div><div id="normList">'+calcNorms().map(row).join('')+'</div><button type="button" class="action small" id="normAdd">＋ Добавить кабель</button><div class="foot"><button class="action" type="button" id="normReset" style="margin-right:auto">По умолчанию</button><button class="action" type="button" id="normBack">Назад</button><button class="action primary" type="button" id="normSave">Сохранить</button></div>');
  let bind=()=>document.querySelectorAll('#normList .connDel').forEach(b=>b.onclick=()=>b.closest('.normrow').remove());bind();
  $('normAdd').onclick=()=>{$('normList').insertAdjacentHTML('beforeend',row({s:'',conn:'',kw:''}));bind()};
  $('normBack').onclick=()=>calcModal(pre);
  $('normReset').onclick=()=>{$('normList').innerHTML=NORMS_DEFAULT.map(row).join('');bind()};
  $('normSave').onclick=async()=>{let n=[...document.querySelectorAll('.normrow')].map(r=>({s:parseFloat(r.querySelector('.nS').value.replace(',','.')),conn:r.querySelector('.nC').value.trim(),kw:parseFloat(r.querySelector('.nK').value.replace(',','.'))})).filter(r=>r.s>0&&r.kw>0).sort((a,b)=>a.s-b.s);
    if(!n.length)return toast('Добавьте хотя бы один кабель');
    try{await api().saveNorms(n);toast('Нормы сохранены');calcModal(pre)}catch(err){console.error(err);toast(errText(err))}};
}

/* ---------- контакты на точке ---------- */
const venueContacts=v=>Array.isArray(v.contacts)?v.contacts.filter(c=>c&&(c.name||c.phone)):[];
const telDigits=p=>{let d=String(p||'').replace(/\D/g,'');if(d.length===11&&d[0]==='8')d='7'+d.slice(1);if(d.length===10)d='7'+d;return d};
const contactHtml=c=>{let d=telDigits(c.phone);return '<div class="vconn contact"><span>'+esc(c.name||'Контакт')+(c.phone?'<small>'+esc(c.phone)+'</small>':'')+'</span>'+(d?'<span class="cbtns"><a class="action small" href="tel:+'+d+'">Позвонить</a><a class="action small" href="https://wa.me/'+d+'" target="_blank" rel="noopener">WhatsApp</a></span>':'')+'</div>'};

/* ---------- статистика ---------- */
async function statsModal(days){
  days=days||30;
  show('<button class="x" id="close">×</button><h2>Статистика</h2><div class="empty">Считаем…</div>');
  let since=Date.now()-days*DAY,evs;
  try{evs=store.mode==='cloud'?await store.cloud.loadEventsSince(since):(db.events||[]).filter(e=>(e.ts||0)>=since)}catch(err){console.error(err);show('<button class="x" id="close">×</button><h2>Статистика</h2><div class="empty warn">Не удалось загрузить историю: '+esc(err.code||err.message)+'</div>');return}
  let issued=evs.filter(e=>['выезд','довоз','стационар'].includes(e.action)),byItem=new Map,trips=new Map;
  issued.forEach(e=>{let k=e.itemId!=null?+e.itemId:e.name;let r=byItem.get(k)||{qty:0,n:0,name:e.name};r.qty+=+e.qty||0;r.n++;byItem.set(k,r)});
  issued.filter(e=>e.action==='выезд').forEach(e=>{let day=new Date(e.ts||Date.now()).toDateString(),k=e.place+'|'+day;if(!trips.has(k))trips.set(k,e.place)});
  let places=new Map;[...trips.values()].forEach(p=>places.set(p,(places.get(p)||0)+1));
  let top=[...byItem.entries()].map(([k,r])=>({...r,x:db.items.find(x=>x.id===k)})).sort((a,b)=>b.qty-a.qty).slice(0,10),max=top[0]?.qty||1;
  let used=new Set([...byItem.keys()]),idle=db.items.filter(x=>!used.has(x.id)&&!used.has(x.name)&&!committedQty(x));
  let busy=db.items.filter(x=>x.qty>0&&!available(x)),util=db.items.filter(x=>x.qty>0).map(x=>({x,p:committedQty(x)/x.qty})).filter(r=>r.p>0&&r.p<1).sort((a,b)=>b.p-a.p).slice(0,8);
  let bar=(label,sub,val,p)=>'<div class="statrow"><div class="statlbl"><b>'+label+'</b>'+(sub?'<small>'+sub+'</small>':'')+'</div><div class="statbar"><i style="width:'+Math.max(4,Math.round(p*100))+'%"></i></div><span class="whq">'+val+'</span></div>';
  let sec=(t,h)=>h?'<div class="infosec"><div class="infoh">'+t+'</div>'+h+'</div>':'';
  let firstTs=evs.reduce((m,e)=>Math.min(m,e.ts||Infinity),Infinity);
  show('<button class="x" id="close">×</button><h2>Статистика</h2><div class="seg" id="statDays">'+[[7,'7 дней'],[30,'30 дней'],[90,'90 дней']].map(([d,l])=>'<label><input type="radio" name="sd" value="'+d+'"'+(d===days?' checked':'')+'><span>'+l+'</span></label>').join('')+'</div>'
    +'<div class="calcres" style="margin-top:12px"><div><span>Выездов</span><b>'+trips.size+'</b></div><div><span>Выдано единиц</span><b>'+issued.reduce((n,e)=>n+(+e.qty||0),0)+'</b></div><div><span>Сейчас всё выдано</span><b>'+busy.length+'</b></div></div>'
    +(isFinite(firstTs)&&firstTs>since+DAY?'<div class="hint" style="margin-top:6px">История ведётся с '+new Date(firstTs).toLocaleDateString('ru-RU')+', поэтому данных пока меньше, чем за весь период.</div>':'')
    +sec('Сейчас нет на складе',busy.map(x=>bar(esc(x.name),x.size?esc(x.size):'','0 из '+x.qty,1)).join(''))
    +sec('Почти всё выдано',util.map(r=>bar(esc(r.x.name),r.x.size?esc(r.x.size):'',available(r.x)+' из '+r.x.qty,r.p)).join(''))
    +sec('Чаще всего берут',top.map(r=>bar(esc(r.x?.name||r.name),r.x?.size?esc(r.x.size):'',r.qty+' '+esc(r.x?.unit||'шт')+' · '+r.n+' раз',r.qty/max)).join('')||'<div class="hint">За этот период выдач не было</div>')
    +sec('Популярные точки',[...places.entries()].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([p,n],i,arr)=>bar(esc(p),'',n+' '+plural(n,'выезд','выезда','выездов'),n/arr[0][1])).join(''))
    +(idle.length?'<details class="infosec"><summary class="infoh">Не брали за '+days+' дн. · '+idle.length+'</summary><div class="hint">'+idle.map(x=>esc(x.name)+(x.size?' ('+esc(x.size)+')':'')).join(', ')+'</div></details>':'')
    +'<div class="foot"><button class="action" id="cancel">Закрыть</button></div>');
  document.querySelectorAll('#statDays input').forEach(r=>r.onchange=()=>statsModal(+r.value));
}

/* ---------- задачи ---------- */
// tasks/{id}: {title,text,assignees:[email] (пусто = всем),due:'YYYY-MM-DD',createdBy,createdAt,status:'open'|'done',doneBy,doneAt,pushPending}.
// Пишет и удаляет админ, сотрудник отмечает выполнение. pushPending снимает tools/notify_tasks.py после отправки пуша.
const myEmail=()=>String(store.user?.email||'').toLowerCase();
const taskWho=t=>Array.isArray(t.assignees)?t.assignees:[];
const taskMine=t=>!store.user||!taskWho(t).length||taskWho(t).includes(myEmail());
const taskOpen=t=>t.status!=='done';
const taskLate=t=>taskOpen(t)&&t.due&&t.due<todayISO();
const openTasks=()=>(db.tasks||[]).filter(t=>taskOpen(t)&&taskMine(t));
const staffList=()=>(store.staff||[]).map(e=>({email:e,name:staffName(e)})).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
const taskWhoText=t=>taskWho(t).length?taskWho(t).map(staffName).join(', '):'всем';
const taskTime=iso=>{let d=new Date(iso);return isNaN(d)?'':d.toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})};
let taskFilter='';
function taskText(t){return (taskOpen(t)?'':'[Готово] ')+t.title+(t.text?'\n'+t.text:'')+'\nКому: '+taskWhoText(t)+(t.due?' · срок '+fmtDate(t.due):'')}
function taskStatusLine(t){
  if(!taskOpen(t))return 'Выполнено'+(t.doneBy?': '+esc(staffName(t.doneBy)):'')+(t.doneAt?' · '+esc(taskTime(t.doneAt)):'');
  if(!store.isAdmin||store.mode!=='cloud')return '';
  return t.pushPending?'Уведомление отправляется…':t.pushSent>0?'Уведомление отправлено · устройств: '+t.pushSent:t.pushSent===0?'Уведомление не дошло: у получателей не включён колокольчик':'';
}
const DAYW=['вс','пн','вт','ср','чт','пт','сб'];
function dayLabel(iso){if(!iso)return 'Задачи без срока';let d=new Date(iso+'T00:00:00'),t=todayISO(),diff=Math.round((d-new Date(t+'T00:00:00'))/DAY);
  let base=d.toLocaleDateString('ru-RU',{day:'numeric',month:'long'});return 'Задачи на '+base+' · '+(diff===0?'сегодня':diff===1?'завтра':diff===-1?'вчера':DAYW[d.getDay()])}
const canMark=t=>store.isAdmin||taskMine(t);
// Каждое нажатие галочки пишем в историю: видно, кто отметил, даже если потом сняли.
async function setTaskDone(t,done){await api().updateTask(t.id,done?{status:'done',doneBy:myEmail(),doneAt:new Date().toISOString()}:{status:'open',doneBy:'',doneAt:''});
  let who=actorName('');api().logEvent({id:'event-'+uid(),at:new Date().toLocaleString('ru-RU'),ts:Date.now(),taskId:t.id,name:t.title,qty:0,place:'',person:who,action:done?'задача выполнена':'отметка снята',note:(t.due?'задачи на '+fmtDate(t.due):'')+(!done&&t.doneBy?(t.due?' · ':'')+'отмечал: '+staffName(t.doneBy):''),by:store.user?.email||''}).catch(err=>console.warn('task log',err))}
function taskRow(t){
  let late=taskLate(t),meta=taskWhoText(t)!=='всем'?esc('для: '+taskWhoText(t)):'',doneLine=!taskOpen(t)?'<span class="donewho">✓ Отметил: '+esc(t.doneBy?staffName(t.doneBy):'неизвестно')+(t.doneAt?', '+esc(taskTime(t.doneAt)):'')+'</span>':'';
  return '<div class="taskrow'+(taskOpen(t)?'':' done')+(late?' late':'')+'"><label class="tcheck"><input type="checkbox" data-task-check="'+esc(t.id)+'"'+(taskOpen(t)?'':' checked')+(canMark(t)?'':' disabled')+' aria-label="Выполнено"></label>'
    +'<details><summary><span class="ttitle">'+esc(t.title)+'</span>'+doneLine+(meta?'<small>'+meta+'</small>':'')+'</summary>'
    +(t.text?'<div class="tasktext">'+esc(t.text)+'</div>':'')
    +'<div class="outmeta">Кому: '+esc(taskWhoText(t))+(t.createdBy?' · от: '+esc(staffName(t.createdBy)):'')+(t.createdAt?' · '+esc(taskTime(t.createdAt)):'')+'</div>'
    +(taskStatusLine(t)?'<div class="tdline">'+taskStatusLine(t)+'</div>':'')
    +'</details>'+(store.isAdmin?'<button type="button" class="deBtn tedit" data-task-edit="'+esc(t.id)+'" aria-label="Изменить задачу">✎</button>':'')+'</div>';
}
const dayText=(label,arr)=>label+'\nСделано '+arr.filter(t=>!taskOpen(t)).length+' из '+arr.length+'\n\n'+arr.map(t=>(taskOpen(t)?'☐ ':'✅ ')+t.title+(taskWho(t).length?' ('+taskWhoText(t)+')':'')+(!taskOpen(t)&&t.doneBy?' — отметил '+staffName(t.doneBy)+(t.doneAt?', '+taskTime(t.doneAt):''):'')).join('\n');
function renderTasks(q){
  let f=taskFilter||(store.isAdmin?'all':'mine'),today=todayISO(),match=t=>[t.title,t.text,taskWhoText(t)].join(' ').toLowerCase().includes(q);
  let groups=[];
  if(f==='done'){
    let list=(db.tasks||[]).filter(t=>!taskOpen(t)&&match(t)).sort((a,b)=>String(b.doneAt||'').localeCompare(String(a.doneAt||'')));
    if(list.length)groups.push({key:'done',label:'Выполненные задачи',arr:list});
  }else{
    let byDay=new Map;(db.tasks||[]).filter(t=>(f==='all'||taskMine(t))&&match(t)).forEach(t=>{let k=t.due||'';if(!byDay.has(k))byDay.set(k,[]);byDay.get(k).push(t)});
    // Прошедшие дни, где всё сделано, уходят в «Готово»; сегодня и будущее видно целиком; без срока — только несделанное.
    [...byDay.keys()].sort((a,b)=>(a===''?1:0)-(b===''?1:0)||a.localeCompare(b)).forEach(k=>{let arr=byDay.get(k);if(k===''||k<today)arr=k===''?arr.filter(taskOpen):arr;if(!arr.some(taskOpen)&&(k===''||k<today))return;
      arr=arr.slice().sort((a,b)=>(taskOpen(b)-taskOpen(a))||String(a.createdAt).localeCompare(String(b.createdAt)));groups.push({key:k,label:dayLabel(k),arr})});
  }
  $('content').innerHTML='<div class="taskbar"><div class="seg">'+[['mine','Мои'],['all','Все'],['done','Готово']].map(([v,l])=>'<label><input type="radio" name="tf" value="'+v+'"'+(v===f?' checked':'')+'><span>'+l+'</span></label>').join('')+'</div></div>'
    +(groups.length?groups.map((g,i)=>{let done=g.arr.filter(t=>!taskOpen(t)).length,left=g.arr.length-done,past=g.key&&g.key!=='done'&&g.key<today;
      return '<section class="outcard taskday'+(past&&left?' late':'')+'"><div class="dayhead"><div><b>'+esc(g.label)+'</b><small class="'+(past&&left?'latetxt':'')+'">'+(g.key==='done'?g.arr.length+' '+plural(g.arr.length,'задача','задачи','задач'):past&&left?'не сделано: '+left+' из '+g.arr.length:'сделано '+done+' из '+g.arr.length)+'</small></div>'+(store.isAdmin&&g.key!=='done'?'<button type="button" class="linkbtn" data-day-edit="'+i+'">Изменить</button>':'')+'</div>'
        +(g.key!=='done'&&g.arr.length>1?'<div class="daybar"><i style="width:'+Math.round(done/g.arr.length*100)+'%"></i></div>':'')+g.arr.map(taskRow).join('')+'</section>'}).join('')
    :'<div class="empty">'+(q?'Задача не найдена':f==='done'?'Выполненных задач пока нет':'Задач нет'+(store.isAdmin?'. Нажмите «＋», чтобы написать задачи — можно сразу несколько на день.':''))+'</div>');
  document.querySelectorAll('input[name=tf]').forEach(r=>r.onchange=()=>{taskFilter=r.value;render()});
  let byId=id=>(db.tasks||[]).find(t=>t.id===id);
  document.querySelectorAll('[data-day-edit]').forEach(b=>b.onclick=()=>{let g=groups[+b.dataset.dayEdit];dayModal(g.key,g.label)});
  document.querySelectorAll('[data-task-edit]').forEach(b=>b.onclick=()=>taskModal(b.dataset.taskEdit));
  document.querySelectorAll('[data-task-check]').forEach(c=>c.onchange=async()=>{let t=byId(c.dataset.taskCheck);if(!t)return;c.disabled=true;
    try{await setTaskDone(t,c.checked)}catch(err){console.error(err);c.checked=!c.checked;c.disabled=false;toast(errText(err))}});
}
// Строки «каждая с новой строки» → названия задач (без маркеров списка «-», «•», «1)»).
const taskLines=str=>String(str||'').split(String.fromCharCode(10)).map(x=>{x=x.trim();while(x&&'-•*·–'.includes(x[0]))x=x.slice(1).trim();return x.replace(/^[0-9]+[.)]/,'').trim()}).filter(Boolean).map(x=>x.slice(0,160));
function whoChips(who){let people=staffList();who.forEach(e=>{if(!people.some(p=>p.email===e))people.push({email:e,name:staffName(e)})});
  return people.length?'<div class="whochips"><label><input type="checkbox" class="whoAll"'+(who.length?'':' checked')+'><span>Всем</span></label>'+people.map(p=>'<label><input type="checkbox" class="whoOne" value="'+esc(p.email)+'"'+(who.includes(p.email)?' checked':'')+'><span>'+esc(p.name)+'</span></label>').join('')+'</div>':''}
function bindWho(root,onChange){let all=root.querySelector('.whoAll'),boxes=[...root.querySelectorAll('.whoOne')];if(!all)return ()=>[];
  boxes.forEach(b=>b.onchange=()=>{all.checked=!boxes.some(x=>x.checked);onChange&&onChange()});all.onchange=()=>{if(all.checked)boxes.forEach(b=>b.checked=false);else all.checked=!boxes.some(x=>x.checked);onChange&&onChange()};
  return ()=>boxes.filter(b=>b.checked).map(b=>b.value)}
// Правка дня целиком: текст каждой задачи, ✎ — полная правка одной, × — удалить; день и «кому» — сразу для всех; дописать новые.
function dayModal(key,label){
  if(adminOnly())return;
  let arr=(db.tasks||[]).filter(t=>(t.due||'')===key&&(key||taskOpen(t)));
  let whoSets=[...new Set(arr.map(t=>JSON.stringify(taskWho(t).slice().sort())))],same=whoSets.length<=1,who=same&&arr[0]?taskWho(arr[0]):[];
  let row=t=>'<div class="dayedit'+(taskOpen(t)?'':' isdone')+'" data-id="'+esc(t.id)+'"><textarea class="deTitle" rows="1" maxlength="160">'+esc(t.title)+'</textarea><button type="button" class="deBtn deEdit" aria-label="Открыть задачу">✎</button><button type="button" class="deBtn deDel" aria-label="Удалить задачу">×</button>'+(taskOpen(t)?'':'<small class="dedone">✓ выполнено'+(t.doneBy?' · '+esc(staffName(t.doneBy)):'')+'</small>')+'</div>';
  show('<button class="x" id="close">×</button><h2>'+esc(label)+'</h2><p>✎ — открыть задачу целиком, × — удалить.</p><div id="deList">'+arr.map(row).join('')+'</div>'
    +'<div class="field"><label>Добавить задачи — каждая с новой строки</label><textarea id="deNew" rows="3" maxlength="4000"></textarea></div>'
    +'<div class="field"><label>День для всех задач</label><input type="date" id="deDay" value="'+esc(key)+'"><div class="hint">Поменяйте, чтобы перенести весь список; сотрите — будет без срока</div></div>'
    +'<div class="field" id="deWho"><label>Кому — для всех задач дня</label>'+(same?'':'<div class="hint" style="margin-bottom:6px">Сейчас у задач разные получатели. Выберите — и это применится ко всем.</div>')+whoChips(who)+'</div>'
    +'<div class="foot"><button class="action" type="button" id="cancel">Отмена</button><button class="action primary" type="button" id="deSave">Сохранить</button></div>');
  let grow=ta=>{ta.style.height='auto';ta.style.height=ta.scrollHeight+'px'};document.querySelectorAll('#deList .deTitle').forEach(ta=>{grow(ta);ta.oninput=()=>grow(ta)});
  let whoTouched=false,getWho=bindWho($('deWho'),()=>whoTouched=true),removed=new Set;
  document.querySelectorAll('#deList .deDel').forEach(b=>b.onclick=()=>{let r=b.closest('.dayedit');removed.add(r.dataset.id);r.remove()});
  document.querySelectorAll('#deList .deEdit').forEach(b=>b.onclick=()=>taskModal(b.closest('.dayedit').dataset.id));
  $('deSave').onclick=async()=>{let cur=new Map(arr.map(t=>[t.id,t])),day=$('deDay').value||'',newWho=whoTouched?getWho():null,patches=[];
    document.querySelectorAll('#deList .dayedit').forEach(r=>{let t=cur.get(r.dataset.id);if(!t)return;let v=r.querySelector('.deTitle').value.replace(/\s+/g,' ').trim(),p={};
      if(v&&v!==t.title)p.title=v;if(day!==(t.due||''))p.due=day;
      if(newWho&&JSON.stringify(newWho.slice().sort())!==JSON.stringify(taskWho(t).slice().sort()))p.assignees=newWho;
      if(Object.keys(p).length){if(taskOpen(t)&&(p.due!==undefined||p.assignees))p.pushPending=true;patches.push([t,p])}});
    let adds=taskLines($('deNew').value),dels=[...removed].map(id=>cur.get(id)).filter(Boolean);
    if(!patches.length&&!adds.length&&!dels.length)return hide();
    if(dels.length&&!confirm('Удалить задач: '+dels.length+'?'))return;
    $('deSave').disabled=true;
    try{for(const [t,p] of patches)await api().updateTask(t.id,p);
      for(const t of dels)await api().deleteTask(t.id);
      if(adds.length){let now=new Date().toISOString(),base=Date.now().toString(36),batch=adds.length>1?'b-'+base+'-'+Math.random().toString(36).slice(2,6):'';
        await api().createTasks(adds.map((title,i)=>({id:'t-'+base+'-'+i+'-'+Math.random().toString(36).slice(2,6),title,text:'',assignees:newWho||(arr[0]?taskWho(arr[0]).slice():[]),due:day,...(batch?{batch}:{}),status:'open',doneBy:'',doneAt:'',createdBy:myEmail(),createdAt:now,pushPending:true})))}
      hide();toast('Сохранено')}catch(err){console.error(err);toast(errText(err))}finally{if($('deSave'))$('deSave').disabled=false}};
}
function taskModal(id,preText){
  if(adminOnly())return;
  let t=id?(db.tasks||[]).find(z=>z.id===id):null;if(id&&!t)return;
  let who=t?taskWho(t):[],people=staffList(),picked=pickedRows().length;
  who.forEach(e=>{if(!people.some(p=>p.email===e))people.push({email:e,name:staffName(e)})});
  // Новая: каждая строка — отдельная задача на выбранный день. Правка — одна задача.
  show('<button class="x" id="close">×</button><h2>'+(t?'Изменить задачу':'Новые задачи')+'</h2><form id="taskForm"><div class="field"><label>'+(t?'Что сделать':'Что сделать — каждая задача с новой строки')+'</label>'
    +(t?'<input name="title" required maxlength="160" value="'+esc(t.title)+'">':'<textarea name="title" rows="5" maxlength="4000" placeholder="Собрать щиты на Rixos&#10;Проверить УЗО на щите 125А&#10;Забрать каппы с театра"></textarea><div class="hint" id="taskCount"></div>')+'</div>'
    +'<div class="field"><label>Подробности'+(t?'':' (общие для всех)')+'</label><textarea name="text" rows="3" maxlength="4000" placeholder="Можно оставить пустым">'+esc(t?.text||preText||'')+'</textarea>'+(picked&&!preText?'<button type="button" class="action small" id="taskPick" style="margin-top:6px">＋ Вставить отобранное ('+picked+')</button>':'')+'</div>'
    +(people.length?'<div class="field"><label>Кому</label><div class="whochips"><label><input type="checkbox" id="whoAll"'+(who.length?'':' checked')+'><span>Всем</span></label>'+people.map(p=>'<label><input type="checkbox" name="who" value="'+esc(p.email)+'"'+(who.includes(p.email)?' checked':'')+'><span>'+esc(p.name)+'</span></label>').join('')+'</div></div>':'')
    +'<div class="field"><label>На какой день</label><input type="date" name="due" value="'+esc(t?t.due||'':todayISO())+'"><div class="hint">Можно стереть — тогда без срока</div></div><div class="foot">'+(t?'<button class="action danger" type="button" id="taskDel">Удалить</button>':'')+'<button class="action" type="button" id="cancel">Отмена</button><button class="action primary" id="taskSave">'+(t?'Сохранить':'Отправить')+'</button></div></form>');
  let boxes=[...document.querySelectorAll('#taskForm input[name=who]')],all=$('whoAll'),lines=()=>String(document.querySelector('#taskForm [name=title]').value).split('\n').map(x=>x.replace(/^\s*(?:[-•*·]|\d+[.)])\s*/,'').trim()).filter(Boolean).map(x=>x.slice(0,160));
  boxes.forEach(b=>b.onchange=()=>{all.checked=!boxes.some(x=>x.checked)});
  if(all)all.onchange=()=>{if(all.checked)boxes.forEach(b=>b.checked=false);else all.checked=!boxes.some(x=>x.checked)};
  if($('taskCount')){let ta=document.querySelector('#taskForm [name=title]'),upd=()=>{let n=lines().length;$('taskCount').textContent=n>1?'Будет создано задач: '+n:'';$('taskSave').textContent=n>1?'Отправить '+n:'Отправить'};ta.oninput=upd;upd();setTimeout(()=>ta.focus(),50)}
  if($('taskPick'))$('taskPick').onclick=()=>{let ta=document.querySelector('#taskForm [name=text]');ta.value=(ta.value.trim()?ta.value.trim()+'\n\n':'')+pickedText();$('taskPick').remove()};
  $('taskForm').onsubmit=async e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target)),f={text:d.text.trim(),assignees:boxes.filter(b=>b.checked).map(b=>b.value),due:d.due||''};
    if(t){let title=d.title.trim();if(!title)return toast('Напишите, что сделать');f.title=title;
      let changed=t.title!==f.title||t.text!==f.text||t.due!==f.due||JSON.stringify(taskWho(t).slice().sort())!==JSON.stringify(f.assignees.slice().sort());if(!changed)return hide()}
    let ls=t?[]:lines();if(!t&&!ls.length)return toast('Напишите хотя бы одну задачу');if(ls.length>40)return toast('За раз можно до 40 задач');
    $('taskSave').disabled=true;
    try{if(t)await api().updateTask(t.id,{...f,...(taskOpen(t)?{pushPending:true}:{})});
      else{let now=new Date().toISOString(),base=Date.now().toString(36),batch=ls.length>1?'b-'+base+'-'+Math.random().toString(36).slice(2,6):'';
        let list=ls.map((title,i)=>({id:'t-'+base+'-'+i+'-'+Math.random().toString(36).slice(2,6),title,...f,...(batch?{batch}:{}),status:'open',doneBy:'',doneAt:'',createdBy:myEmail(),createdAt:now,pushPending:true}));
        await api().createTasks(list)}
      hide();toast(t?'Задача сохранена':ls.length>1?'Отправлено задач: '+ls.length:'Задача отправлена');if(screen!=='Задачи'){screen='Задачи';render();window.scrollTo(0,0)}
    }catch(err){console.error(err);toast(errText(err))}finally{if($('taskSave'))$('taskSave').disabled=false}};
  if($('taskDel'))$('taskDel').onclick=async()=>{if(!confirm('Удалить задачу «'+t.title+'»?'))return;try{await api().deleteTask(t.id);hide();toast('Задача удалена')}catch(err){console.error(err);toast(errText(err))}};
}
// Пока приложение открыто, новая задача видна сразу (без ожидания пуша).
function announceTasks(){
  let key=KP+'-tasks-seen-'+myEmail(),seen='';try{seen=localStorage.getItem(key)||''}catch(err){}
  let max=(db.tasks||[]).reduce((m,t)=>String(t.createdAt||'')>m?String(t.createdAt):m,seen);
  let fresh=seen?openTasks().filter(t=>String(t.createdAt||'')>seen&&t.createdBy!==myEmail()):[];
  try{localStorage.setItem(key,max||new Date().toISOString())}catch(err){}
  if(fresh.length&&screen!=='Задачи')toast(fresh.length===1?'Новая задача: '+fresh[0].title:'Новых задач: '+fresh.length,{label:'Открыть',run:()=>goTasks()});
}
// Пока приложение открыто, «вам везут» видно сразу.
function announceNotices(){
  let key=KP+'-notices-seen-'+myEmail(),seen='';try{seen=localStorage.getItem(key)||''}catch(err){}
  let list=(db.notices||[]).slice().sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))),max=list[0]?String(list[0].createdAt):seen;
  let fresh=seen?list.filter(n=>String(n.createdAt||'')>seen):[];
  try{localStorage.setItem(key,max&&max>seen?max:(seen||new Date().toISOString()))}catch(err){}
  if(fresh.length&&$('shade').classList.contains('open')){toast((fresh[0].title||'Уведомление')+': '+String(fresh[0].body||'').split(String.fromCharCode(10))[0],{label:'К выездам',run:()=>{hide();screen='На выезде';render();window.scrollTo(0,0)}});return}
  if(fresh.length)show('<button class="x" id="close">×</button><h2>'+esc(fresh[0].title||'Уведомление')+'</h2>'+fresh.map(n=>'<div class="notice"><div class="tasktext">'+esc(n.body||'')+'</div><small>'+esc(taskTime(n.createdAt))+'</small></div>').join('')+'<div class="foot"><button class="action" id="cancel">Закрыть</button><button class="action primary" id="noticeGo">К выездам</button></div>'),$('noticeGo').onclick=()=>{hide();screen='На выезде';render();window.scrollTo(0,0)};
}

/* ---------- напоминалка ---------- */
// reminders/{id}: {text, at (ISO), createdBy, createdAt, status:'open'|'done', doneAt, pushPending}.
// Пишет любой сотрудник; видят все; пуш в назначенное время — автору (tools/notify_tasks.py).
const ALARM='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/></svg>';
let remTab='mine',remEdit=null;
const remMine=r=>!store.user||String(r.createdBy||'').toLowerCase()===myEmail();
const remOpen=r=>r.status!=='done';
const remDue=r=>remOpen(r)&&r.at&&new Date(r.at)<=new Date();
const remCanEdit=r=>store.isAdmin||remMine(r);
function remBadge(){let b=$('remBtn');if(!b)return;let mine=(db.reminders||[]).filter(r=>remOpen(r)&&remMine(r)),due=mine.filter(remDue).length;
  b.querySelector('strong').textContent=mine.length;b.classList.toggle('due',!!due);b.querySelector('small').textContent=due?'пора: '+due:''}
function remWhen(iso){let d=new Date(iso);if(isNaN(d))return '';let t=d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}),k=toLocalInput(iso).slice(0,10),now=new Date(),z=n=>toLocalInput(new Date(now.getFullYear(),now.getMonth(),now.getDate()+n).toISOString()).slice(0,10);
  return (k===z(0)?'сегодня':k===z(1)?'завтра':k===z(-1)?'вчера':d.toLocaleDateString('ru-RU',{day:'numeric',month:'long'}))+', '+t}
function remRow(r){
  let due=remDue(r);
  return '<div class="remrow'+(remOpen(r)?'':' done')+(due?' due':'')+'"><label class="tcheck"><input type="checkbox" data-rem-check="'+esc(r.id)+'"'+(remOpen(r)?'':' checked')+(remCanEdit(r)?'':' disabled')+'><span></span></label>'
    +'<div class="remmain"><div class="remtext">'+esc(r.text)+'</div><div class="remmeta"><b>'+(due?'Пора: ':'')+esc(remWhen(r.at))+'</b>'+(remTab==='all'||!remMine(r)?' · '+esc(staffName(r.createdBy)):'')+'</div></div>'
    +(remCanEdit(r)?'<button type="button" class="deBtn" data-rem-edit="'+esc(r.id)+'" aria-label="Изменить">✎</button>':'')+'</div>'}
function remindersModal(){
  remEdit=null;
  let all=(db.reminders||[]).filter(r=>remTab==='all'||remMine(r)),open=all.filter(remOpen).sort((a,b)=>String(a.at).localeCompare(String(b.at))),done=all.filter(r=>!remOpen(r)).sort((a,b)=>String(b.doneAt||'').localeCompare(String(a.doneAt||''))).slice(0,15);
  show('<button class="x" id="close">×</button><h2>Напоминалка</h2>'
    +'<button class="action primary remnew" id="remNew" type="button">＋ Новое напоминание</button>'
    +(store.user?'<div class="seg remseg">'+[['mine','Мои'],['all','Все']].map(([v,l])=>'<label><input type="radio" name="remtab" value="'+v+'"'+(remTab===v?' checked':'')+'><span>'+l+'</span></label>').join('')+'</div>':'')
    +(open.length?open.map(remRow).join(''):'<div class="empty small">Напоминаний нет</div>')
    +(done.length?'<details class="remdone"><summary>Сделано · '+done.length+'</summary>'+done.map(remRow).join('')+'</details>':''));
  $('remNew').onclick=()=>remForm();
  document.querySelectorAll('input[name=remtab]').forEach(i=>i.onchange=()=>{remTab=i.value;remindersModal()});
  document.querySelectorAll('[data-rem-edit]').forEach(b=>b.onclick=()=>remForm(b.dataset.remEdit));
  document.querySelectorAll('[data-rem-check]').forEach(c=>c.onchange=async()=>{let r=(db.reminders||[]).find(z=>z.id===c.dataset.remCheck);if(!r)return;c.disabled=true;
    try{await api().updateReminder(r.id,c.checked?{status:'done',doneAt:new Date().toISOString()}:{status:'open',doneAt:'',pushPending:!remDue(r)});remindersModal();remBadge()}catch(err){console.error(err);c.checked=!c.checked;c.disabled=false;toast(errText(err))}});
}
function remForm(id,back){
  let r=id?(db.reminders||[]).find(z=>z.id===id):null;if(id&&!r)return;
  let d0=new Date(),at=r?r.at:new Date(d0.getFullYear(),d0.getMonth(),d0.getDate()+1,10,0).toISOString();
  let quick=[['Через час',()=>new Date(Date.now()+36e5)],['Через 3 часа',()=>new Date(Date.now()+3*36e5)],['Вечером 19:00',()=>{let d=new Date();d.setHours(19,0,0,0);if(d<=new Date())d.setDate(d.getDate()+1);return d}],['Завтра 10:00',()=>{let d=new Date();d.setDate(d.getDate()+1);d.setHours(10,0,0,0);return d}]];
  show('<button class="x" id="close">×</button><h2>'+(r?'Изменить напоминание':'Новое напоминание')+'</h2><form id="remForm">'
    +'<div class="field"><label>Что напомнить</label><textarea name="text" rows="3" maxlength="500" required placeholder="Например: отдал 2 сопли свету (Ерлан) — забрать после демонтажа">'+esc(r?r.text:'')+'</textarea></div>'
    +'<div class="field"><label>Когда напомнить</label><input type="datetime-local" name="at" id="remAt" required value="'+esc(toLocalInput(at))+'"><div class="remquick">'+quick.map(([l],i)=>'<button type="button" class="remchip" data-q="'+i+'">'+l+'</button>').join('')+'</div></div>'
    +'<div class="foot">'+(r?'<button class="action danger" type="button" id="remDel">Удалить</button>':'')+'<button class="action" type="button" id="remBack">Назад</button><button class="action primary" id="remSave">Сохранить</button></div></form>');
  document.querySelectorAll('.remquick [data-q]').forEach(b=>b.onclick=()=>{$('remAt').value=toLocalInput(quick[+b.dataset.q][1]().toISOString())});
  $('remBack').onclick=()=>remindersModal();
  if($('remDel'))$('remDel').onclick=async()=>{if(!confirm('Удалить напоминание?'))return;try{await api().deleteReminder(r.id);remindersModal();remBadge();toast('Напоминание удалено')}catch(err){toast(errText(err))}};
  $('remForm').onsubmit=async e=>{e.preventDefault();let f=Object.fromEntries(new FormData(e.target)),text=String(f.text||'').trim().slice(0,500),when=new Date(f.at);
    if(!text)return toast('Напишите, о чём напомнить');if(isNaN(when))return toast('Укажите день и время');
    $('remSave').disabled=true;let iso=when.toISOString();
    try{if(r)await api().updateReminder(r.id,{text,at:iso,status:'open',doneAt:'',pushPending:true});
      else await api().saveReminder({id:'r-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7),text,at:iso,createdBy:myEmail(),createdAt:new Date().toISOString(),status:'open',doneAt:'',pushPending:true});
      try{localStorage.removeItem(KP+'-rem-seen-'+(r?r.id:''))}catch(err){}
      remindersModal();remBadge();toast('Напомню '+remWhen(iso))}catch(err){console.error(err);$('remSave').disabled=false;toast(errText(err))}};
}
// Пока приложение открыто — показываем наступившее напоминание сразу (пуш придёт и так).
function remCheckDue(){
  remBadge();
  let fresh=(db.reminders||[]).filter(r=>remDue(r)&&remMine(r)&&!localStorage.getItem(KP+'-rem-seen-'+r.id));if(!fresh.length)return;
  fresh.forEach(r=>{try{localStorage.setItem(KP+'-rem-seen-'+r.id,'1')}catch(err){}});
  if($('shade').classList.contains('open')){toast('Напоминание: '+fresh[0].text,{label:'Открыть',run:()=>remindersModal()});return}
  show('<button class="x" id="close">×</button><h2>Напоминание</h2>'+fresh.map(r=>'<div class="notice"><div class="tasktext">'+esc(r.text)+'</div><small>'+esc(remWhen(r.at))+'</small></div>').join('')
    +'<div class="foot"><button class="action" type="button" id="remLater">Через час</button><button class="action primary" type="button" id="remDone">Готово</button></div>');
  $('remDone').onclick=async()=>{try{for(const r of fresh)await api().updateReminder(r.id,{status:'done',doneAt:new Date().toISOString()});hide();remBadge()}catch(err){toast(errText(err))}};
  $('remLater').onclick=async()=>{let iso=new Date(Date.now()+36e5).toISOString();try{for(const r of fresh){await api().updateReminder(r.id,{at:iso,pushPending:true});try{localStorage.removeItem(KP+'-rem-seen-'+r.id)}catch(err){}}hide();remBadge();toast('Напомню через час')}catch(err){toast(errText(err))}};
}
(function(){let tr=document.querySelector('.topright');if(!tr)return;
  let b=document.createElement('button');b.className='sum rembtn';b.id='remBtn';b.type='button';b.title='Напоминалка';b.setAttribute('aria-label','Напоминалка');b.innerHTML='<span>'+ALARM+'Напоминалка</span><strong>0</strong><small></small>';
  b.onclick=e=>{e.stopPropagation();remindersModal()};tr.insertBefore(b,tr.firstChild);
  setInterval(remCheckDue,30000)})();
function goTasks(){screen='Задачи';render();window.scrollTo(0,0)}
function readHash(){if(location.hash==='#rem'){try{history.replaceState(null,'',location.pathname+location.search)}catch(err){}setTimeout(remindersModal,600);return}if(location.hash!=='#tasks')return;try{history.replaceState(null,'',location.pathname+location.search)}catch(err){}hide();goTasks()}

/* ---------- списки текстом ---------- */
const pickedRows=()=>Object.entries(drafts).map(([id,n])=>({x:db.items.find(x=>String(x.id)===id),qty:Number(n)})).filter(r=>r.x&&r.qty>0);
// Строки {x,qty} → текст по категориям, в том же порядке, что на складе.
function rowsText(title,rows){
  let cats=allCats().filter(c=>rows.some(r=>r.x.cat===c));
  return title+'\n'+cats.map(c=>{let order=orderedCategory(c,db.items);return '\n'+c+':\n'+rows.filter(r=>r.x.cat===c).sort((a,b)=>order.indexOf(a.x)-order.indexOf(b.x)).map(r=>'• '+r.x.name+(r.x.size?' ('+r.x.size+')':'')+' — '+r.qty+' '+r.x.unit).join('\n')}).join('\n')+'\n\nВсего позиций: '+rows.length;
}
const pickedText=()=>rowsText('Список оборудования'+(addTarget?' · довоз на «'+addTarget.place+'»':''),pickedRows());
function shareText(title,text,toTask){
  show('<button class="x" id="close">×</button><h2>'+esc(title)+'</h2><p>Текст можно поправить перед отправкой.</p><div class="field"><textarea id="shareArea" rows="12">'+esc(text)+'</textarea></div><div class="foot sharefoot">'+(toTask&&store.isAdmin?'<button class="action" type="button" id="shareTask">В задачу</button>':'')+(navigator.share?'<button class="action" type="button" id="shareSend">Отправить</button>':'')+'<button class="action primary" type="button" id="shareCopy">Скопировать</button></div>');
  let ta=$('shareArea');
  $('shareCopy').onclick=async()=>{let ok=false;try{await navigator.clipboard.writeText(ta.value);ok=true}catch(err){ta.focus();ta.select();try{ok=document.execCommand('copy')}catch(e){}}toast(ok?'Скопировано':'Не получилось — выделите текст и скопируйте вручную')};
  if($('shareSend'))$('shareSend').onclick=()=>navigator.share({text:ta.value}).catch(err=>{if(err.name!=='AbortError')toast('Не удалось отправить — скопируйте текст')});
  if($('shareTask'))$('shareTask').onclick=()=>taskModal(null,ta.value.trim());
}

/* ---------- push notifications ---------- */
const BELL='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>';
function pushOn(){try{return !!(window.Notification&&Notification.permission==='granted'&&localStorage.getItem('sklad-push'))}catch(err){return false}}
// Зелёный колокольчик: заново подписать это устройство и показать пробное уведомление.
async function checkPush(){
  let head='<button class="x" id="close">×</button><h2>Проверка уведомлений</h2>';
  show(head+'<div class="empty">Проверяем…</div>');
  let lines=[],ok=true;
  try{if(!navigator.onLine)throw new Error('нет интернета');await store.cloud.registerPush(true);lines.push(['Телефон подписан заново',true])}catch(err){console.error(err);ok=false;lines.push(['Не удалось подписать: '+(err.code||err.message),false])}
  try{let reg=await navigator.serviceWorker.ready;await reg.showNotification('Проверка уведомлений',{body:'Если вы это видите, телефон показывает уведомления.',icon:'icon-192.png',badge:'icon-192.png',tag:'push-check'});lines.push(['Пробное уведомление отправлено',true])}catch(err){console.error(err);ok=false;lines.push(['Телефон не показал пробное уведомление: '+err.message,false])}
  renderChrome();
  show(head+lines.map(([t,good])=>'<div class="wherow"><span>'+esc(t)+'</span><span class="whq '+(good?'':'latetxt')+'">'+(good?'✓':'✕')+'</span></div>').join('')
    +'<p style="margin-top:12px">'+(ok?'Если пробное уведомление не появилось, проверьте режим «Не беспокоить» или «Сон» и Настройки → Уведомления → это приложение. Если появилось, создайте задачу на себя: настоящее должно прийти примерно за 6 минут.':'Закройте приложение полностью, откройте снова и нажмите на колокольчик ещё раз.')+'</p><div class="foot"><button class="action primary" id="cancel">Понятно</button></div>');
}
async function enableNotifications(){
  let ios=/iP(hone|ad|od)/.test(navigator.userAgent),standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  if(!('Notification' in window)||!('serviceWorker' in navigator)||!('PushManager' in window)){show('<button class="x" id="close">×</button><h2>Уведомления</h2><p>'+(ios&&!standalone?'На iPhone уведомления работают, только если приложение добавлено на экран «Домой». Нажмите «Поделиться» → «На экран „Домой“», откройте приложение с иконки и нажмите колокольчик ещё раз.':'Этот браузер не поддерживает уведомления. Откройте приложение в Chrome или Safari.')+'</p><div class="foot"><button class="action primary" id="cancel">Понятно</button></div>');return}
  let perm=Notification.permission==='granted'?'granted':await Notification.requestPermission();
  if(perm!=='granted'){toast('Уведомления запрещены — разрешите их в настройках телефона');renderChrome();return}
  try{await store.cloud.registerPush();toast('Уведомления включены')}catch(err){console.error(err);toast('Не удалось включить уведомления: '+(err.code||err.message))}
  renderChrome();
}

/* ---------- teardown time & overdue trips ---------- */
// Выезд считается просроченным через 12 часов после окончания демонтажа (время на демонтаж и дорогу).
const OVERDUE_MS=12*3600e3;
const fmtDT=iso=>{let d=new Date(iso);return isNaN(d)?'':d.toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})};
const toLocalInput=iso=>{let d=new Date(iso);if(isNaN(d))return '';let z=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())+'T'+z(d.getHours())+':'+z(d.getMinutes())};
const tripNoteOf=moves=>(moves.find(m=>m.tripNote)||{}).tripNote||'';
const tripNoteLine=(trip,ms,attr)=>{attr=attr||'data-trip-note';let n=tripNoteOf(ms);return n?'<div class="tnote"><b>Комментарий:</b> '+esc(n)+' <button class="linkbtn" '+attr+'="'+esc(trip)+'">изменить</button></div>':'<button class="linkbtn" '+attr+'="'+esc(trip)+'">＋ Комментарий</button>'};
const tripTeardown=moves=>moves.reduce((t,m)=>m.teardownAt&&(!t||m.teardownAt>t)?m.teardownAt:t,'');
const isOverdue=iso=>!!iso&&Date.now()>new Date(iso).getTime()+OVERDUE_MS;
function overdueTrips(){let g=new Map;db.items.forEach(x=>moveRows(x,'out').forEach(m=>{let k=m.tripId||m.id;if(!g.has(k))g.set(k,[]);g.get(k).push(m)}));return [...g.values()].filter(ms=>isOverdue(tripTeardown(ms))).length}
function hoursAgo(iso){let h=Math.floor((Date.now()-new Date(iso).getTime())/3600e3);return h+' '+plural(h,'час','часа','часов')}

/* ---------- safety reminder after a trip is confirmed ---------- */
const WARN_SVG='<svg class="warnsign" viewBox="0 0 120 108" aria-hidden="true"><defs><linearGradient id="wgR" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6b5e"/><stop offset=".5" stop-color="#e5141d"/><stop offset="1" stop-color="#a8050e"/></linearGradient><linearGradient id="wgH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><filter id="wgS" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#6d0007" flood-opacity=".35"/></filter></defs><g filter="url(#wgS)"><path d="M60 10 L111 97 H9 Z" fill="#fff" stroke="url(#wgR)" stroke-width="15" stroke-linejoin="round"/><rect x="52.5" y="35" width="15" height="38" rx="7.5" fill="url(#wgR)"/><circle cx="60" cy="85" r="8" fill="url(#wgR)"/></g><path d="M54 14 L16 90" stroke="url(#wgH)" stroke-width="3.5" stroke-linecap="round" opacity=".7"/><rect x="55" y="38" width="4" height="22" rx="2" fill="#fff" opacity=".45"/><circle cx="57.5" cy="82.5" r="2.2" fill="#fff" opacity=".5"/></svg>';
function safetyNotice(){show('<div class="safety">'+WARN_SVG+'<h2>Не забудь СИЗ<br>и соблюдай ТБ</h2><button class="action primary" id="cancel">Понятно</button></div>')}

/* ---------- issue: trip or stationary ---------- */
function issueModal(){
  let picked=Object.entries(drafts).map(([id,n])=>[db.items.find(x=>String(x.id)===id),Number(n)]).filter(([x,n])=>x&&n>0);if(!picked.length)return toast('Сначала выберите оборудование');
  let points=[...new Set([...(db.points||[]),...db.items.flatMap(x=>moveRows(x,'out').map(m=>m.place)).filter(Boolean)])];
  let trips=new Map;db.items.forEach(x=>moveRows(x,'out').forEach(m=>{let k=m.tripId||m.id;if(!trips.has(k))trips.set(k,{place:m.place,person:m.person,teardownAt:''});let t=trips.get(k);if(m.teardownAt&&m.teardownAt>t.teardownAt)t.teardownAt=m.teardownAt}));
  let stations=[...new Set(db.items.flatMap(x=>x.fixed.map(m=>m.place)).filter(Boolean))];
  let pre=addTarget?(addTarget.kind==='trip'?'trip:'+addTarget.key:'station:'+addTarget.place):'';
  let recent=addTarget?[]:recentPlaces().map(v=>{if(v.startsWith('venue:')){let z=venueById(v.slice(6));return z?[v,z.name+(z.address?' · '+z.address:'')]:null}return points.includes(v)?[v,v]:null}).filter(Boolean);
  let opt=(v,label)=>`<option value="${esc(v)}" ${pre===v?'selected':''}>${esc(label)}</option>`;
  let fixedPerson=store.mode==='cloud'&&store.user?staffName(store.user.email):'',lastPerson='';try{lastPerson=localStorage.getItem('sklad-person')||''}catch(err){}
  show(`<button class="x" id="close">×</button><h2>${addTarget?'Довоз на точку':'Шаг 2 · выберите точку'}</h2><p>Выбрано ${picked.length} ${plural(picked.length,'позиция','позиции','позиций')}: ${picked.map(([x,n])=>esc(x.name)+(x.size?' ('+esc(x.size)+')':'')+' × '+n).join(', ')}</p><form id="issue"><div class="field"><label>Точка / мероприятие</label><select name="place" required><option value="">Выберите точку</option>${recent.length?`<optgroup label="Недавние">${recent.map(([v,l])=>opt(v,l)).join('')}</optgroup>`:''}${trips.size?`<optgroup label="Довезти на текущий выезд">${[...trips].map(([k,t])=>opt('trip:'+k,t.place+(t.person?' · '+t.person:''))).join('')}</optgroup>`:''}<optgroup label="Новый выезд">${(db.venues||[]).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru')).map(z=>opt('venue:'+z.id,z.name+(z.address?' · '+z.address:''))).join('')}${points.filter(p=>!(db.venues||[]).some(z=>z.name===p)).map(p=>opt(p,p)).join('')}<option value="__new">＋ Добавить новую точку…</option></optgroup><optgroup label="Стационар"><option value="__station">＋ Новая стационарная точка…</option>${stations.map(p=>opt('station:'+p,'Добавить на «'+p+'»')).join('')}</optgroup></select></div><div class="field" id="newPointField" style="display:none"><label>Название точки</label><input name="newPlace" placeholder="Введите название" maxlength="120" disabled></div><div class="field" id="stationPointField" style="display:none"><label>Где находится стационар</label><input name="stationPlace" placeholder="Например: Астана, театр" maxlength="120" disabled></div><div class="field" id="teardownField"><label>Демонтаж закончится</label><input type="datetime-local" name="teardown" required><div class="hint">Через 12 часов после этого времени, если выезд не вернут на базу, оформившему придёт напоминание</div></div><div class="field" id="tripNoteField"><label id="tripNoteLbl">Комментарий к выезду · необязательно</label><textarea name="tripNote" rows="2" maxlength="500" placeholder="Нюансы: где подключаемся, кого спросить, что взять ещё…"></textarea></div><div class="field"><label>Кто оформляет</label>${fixedPerson?`<div class="issuer">${esc(fixedPerson)}</div>`:`<input name="person" placeholder="Имя сотрудника" required maxlength="80" value="${esc(lastPerson)}">`}</div><div class="foot"><button type="button" class="action" id="cancel">Назад</button><button class="action primary" id="issueSave">Подтвердить →</button></div></form>`);
  let sel=document.querySelector('#issue select[name=place]'),newInput=document.querySelector('#issue input[name=newPlace]'),stationInput=document.querySelector('#issue input[name=stationPlace]');
  sel.onchange=()=>{let isNew=sel.value==='__new',isStation=sel.value==='__station',noTd=isStation||sel.value.startsWith('station:')||sel.value.startsWith('trip:'),td=document.querySelector('#issue input[name=teardown]');$('teardownField').style.display=noTd?'none':'';$('tripNoteField').style.display=sel.value.startsWith('station:')||sel.value.startsWith('trip:')?'none':'';$('tripNoteLbl').textContent=isStation?'Комментарий к точке · необязательно':'Комментарий к выезду · необязательно';td.disabled=noTd;td.required=!noTd;$('newPointField').style.display=isNew?'':'none';$('stationPointField').style.display=isStation?'':'none';newInput.disabled=!isNew;newInput.required=isNew;stationInput.disabled=!isStation;stationInput.required=isStation};
  sel.onchange();
  $('issue').onsubmit=async e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target)),v=d.place||'',venue=v.startsWith('venue:')?venueById(v.slice(6)):null,tripAdd=v.startsWith('trip:'),stAdd=v.startsWith('station:'),extra=tripAdd||stAdd,station=v==='__station'||stAdd,place=(tripAdd?(trips.get(v.slice(5))||{}).place||'':stAdd?v.slice(8):v==='__station'?d.stationPlace:(v==='__new'?d.newPlace:venue?venue.name:v)||'').trim(),person=(fixedPerson||d.person||'').trim();
    if(!place)return toast('Выберите или укажите точку');let teardownAt='';if(tripAdd)teardownAt=(trips.get(v.slice(5))||{}).teardownAt||'';else if(!station){let td=new Date(d.teardown||'');if(isNaN(td))return toast('Укажите, когда закончится демонтаж');teardownAt=td.toISOString()}if(!person)return toast('Укажите сотрудника');
    if(!fixedPerson)try{localStorage.setItem('sklad-person',person)}catch(err){}
    let tripNote=tripAdd?tripNoteOf(db.items.flatMap(x=>moveRows(x,'out')).filter(m=>(m.tripId||m.id)===v.slice(5))):stAdd?tripNoteOf(db.items.flatMap(x=>x.fixed.filter(m=>m.place===place))):String(d.tripNote||'').trim().slice(0,500);
    let tripId=tripAdd?v.slice(5):(station?'СТАЦ-':'ВЫЕЗД-')+Date.now()+'-'+Math.random().toString(36).slice(2,7);
    $('issueSave').disabled=true;
    let ok=await commit(picked.map(([x])=>x.id),ctx=>{
      for(const [x0,n] of picked){let x=ctx.get(x0.id);if(!Number.isInteger(n)||n<1)fail('Проверьте выбранное количество');if(n>available(x))fail('На складе недостаточно «'+x.name+'» — доступно '+available(x));
        let mv={id:uid(),type:station?'fixed':'out',tripId,place,qty:n,person,at:new Date().toISOString()};if(tripNote)mv.tripNote=tripNote;if(!station){if(venue)mv.venueId=venue.id;if(teardownAt)mv.teardownAt=teardownAt;if(store.user)mv.byEmail=String(store.user.email||'').toLowerCase()}(station?x.fixed:x.moves).push(mv);ctx.log(x,extra?'довоз':station?'стационар':'выезд',n,place,person)}
      if(!station)ctx.addPoint(place);
    },extra?'Довоз оформлен':station?'Стационар оформлен':'Выезд оформлен',{undo:true});
    if($('issueSave'))$('issueSave').disabled=false;
    if(ok&&!extra&&!station)rememberPlace(venue?'venue:'+venue.id:place);
    if(ok){drafts={};addTarget=null;hide();screen=station?'Стационар':'На выезде';render();if(!station)safetyNotice()}};
}

/* ---------- backup / restore / history ---------- */
function downloadBackup(name){let data=JSON.stringify({app:'rental-stock',version:1,exportedAt:new Date().toISOString(),db},null,2),url=URL.createObjectURL(new Blob([data],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=(name||'sklad-backup')+'-'+new Date().toISOString().slice(0,16).replace(/[:T]/g,'-')+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500)}
$('backup').onclick=()=>{try{downloadBackup();toast('Резервная копия скачана')}catch(err){toast('Не удалось создать копию')}};
$('restore').onclick=()=>{if(!adminOnly())$('restoreFile').click()};
$('restoreFile').onchange=async e=>{let f=e.target.files?.[0];if(!f)return;if(adminOnly()){e.target.value='';return}
  try{
    let payload=JSON.parse(await f.text()),incoming=payload?.app==='rental-stock'&&payload.version===1?payload.db:null;
    if(!incoming||!Array.isArray(incoming.items)||!Array.isArray(incoming.events)||incoming.items.some(x=>!Number.isInteger(+x.id)||!Number.isInteger(+x.qty)||+x.qty<0||!Array.isArray(x.moves)||!Array.isArray(x.fixed)))throw Error('invalid backup');
    let nd={items:incoming.items.map(normalizeItem),events:incoming.events,points:Array.isArray(incoming.points)?incoming.points:[],...(Array.isArray(incoming.tasks)?{tasks:incoming.tasks}:{}),venues:Array.isArray(incoming.venues)?incoming.venues:[],manualOrder:incoming.manualOrder||{},migratedFromV1:true,clarifiedIncoming:true,movementModelV1:true};dedupeMoveIds(nd.items);
    let cloud=store.mode==='cloud',empty=!db.items.length;
    if(!confirm(empty?'Загрузить '+nd.items.length+' позиций из резервной копии?':'Заменить текущие данные склада'+(cloud?' для ВСЕХ сотрудников':'')+' содержимым резервной копии ('+nd.items.length+' позиций)?'+(cloud?'\n\nПеред заменой текущие данные будут скачаны отдельным файлом.':'')))return;
    if(cloud&&!empty)downloadBackup('sklad-before-restore');
    drafts={};
    if(await uploadAll(nd,'восстановление из копии')&&!cloud)toast('Копия восстановлена');
  }catch(err){console.error(err);toast('Файл не похож на резервную копию склада')}
  finally{e.target.value=''}};
$('search').oninput=()=>{$('searchClear').classList.toggle('on',!!$('search').value);render()};
$('searchClear').onclick=()=>{$('search').value='';$('searchClear').classList.remove('on');render();$('search').focus()};
// История по операциям: одна выдача/возврат = точка, дата и выпадающий список оборудования.
// Позиции одной операции пишутся одновременно; возвраты по одной штуке на ту же точку склеиваем, если между ними до 10 минут.
const HIST_LIMIT=500;
function groupHistory(events){
  let out=[];
  events.forEach(e=>{let g=out[out.length-1],who=(e.person||e.by||'').toLowerCase(),t=+e.ts||0;
    let gap=!e.place||['выезд','довоз','стационар'].includes(e.action)?3e3:6e5;
    let same=g&&g.action===e.action&&g.place===(e.place||'')&&g.who===who&&(t&&g.last?Math.abs(g.last-t)<=gap:e.at&&e.at===g.rows[0].at);
    if(same){g.rows.push(e);g.last=t}else out.push({action:e.action||'',place:e.place||'',who,last:t,rows:[e]})});
  return out;
}
const histName=e=>{let x=e.itemId!=null?db.items.find(i=>i.id===+e.itemId):null;return {name:e.name||'',size:x&&x.name===e.name?x.size:'',unit:x?x.unit:''}};
function histWho(e){let by=e.by?staffName(e.by):'',p=e.person||'';if(!p)return by;return by&&by.toLowerCase()!==p.toLowerCase()&&loginName(e.by).toLowerCase()!==p.toLowerCase()?p+' · записал: '+by:p}
function histGroupHtml(g,i){
  let del=store.isAdmin?'<button type="button" class="linkbtn histdel" data-hist-del="'+i+'">Удалить запись</button>':'';
  let e=g.rows[0],merged=new Map;
  g.rows.forEach(r=>{let k=(r.itemId??r.name)+'|'+(r.note||''),m=merged.get(k);if(m)m.qty+=+r.qty||0;else merged.set(k,{...histName(r),qty:+r.qty||0,note:r.note||''})});
  let rows=[...merged.values()],act=g.action.charAt(0).toUpperCase()+g.action.slice(1),meta=[fmtTime(e).replace(/(\d\d:\d\d):\d\d$/,'$1'),histWho(e)].filter(Boolean).map(esc).join(' · ');
  let qty=r=>r.qty?r.qty+(r.unit?' '+esc(r.unit):''):'';
  // Без точки (правка позиции, проверка) или без количества (перенос демонтажа) раскрывать нечего — обычная строка.
  if(!g.place||rows.every(r=>!r.qty)){let r=rows[0];return '<div class="histop plain"><div class="histhead"><b>'+esc(g.place||r.name+(r.size?' ('+r.size+')':''))+'</b><span class="histact">'+esc(act)+(qty(r)&&!g.place?' · '+qty(r):'')+'</span><small>'+meta+(r.note?' · '+esc(r.note):'')+'</small></div>'+del+'</div>'}
  return '<details class="histop"><summary><div class="histhead"><b>'+esc(g.place)+'</b><span class="histact a-'+(g.action==='выезд'||g.action==='довоз'?'out':g.action==='стационар'?'fix':g.action==='неисправность'?'bad':'in')+'">'+esc(act)+'</span><small>'+meta+' · '+rows.length+' '+plural(rows.length,'позиция','позиции','позиций')+'</small></div></summary>'
    +rows.map(r=>'<div class="wherow"><span><b>'+esc(r.name)+'</b>'+(r.size||r.note?'<small>'+[r.size,r.note].filter(Boolean).map(esc).join(' · ')+'</small>':'')+'</span><span class="whq">'+qty(r)+'</span></div>').join('')+del+'</details>';
}
function showHistory(events){
  let groups=groupHistory(events.slice(0,HIST_LIMIT));
  // Последняя группа могла обрезаться лимитом записей — неполный список не показываем.
  if(events.length>=HIST_LIMIT&&groups.length>1)groups.pop();
  show('<button class="x" id="close">×</button><h2>История</h2><p>Нажмите на точку, чтобы увидеть оборудование.'+(events.length>=HIST_LIMIT?' Показаны последние '+HIST_LIMIT+' записей.':'')+'</p>'+(groups.length?'<div class="field"><input id="histQ" placeholder="Найти точку или оборудование…" autocomplete="off"></div>':'')+'<div id="histList"></div><div class="foot">'+(store.isAdmin&&groups.length?'<button class="action danger" type="button" id="histClear">Очистить…</button>':'')+'<button class="action" id="cancel">Закрыть</button></div>');
  let draw=()=>{let q=($('histQ')?.value||'').toLowerCase().trim(),list=groups.filter(g=>!q||[g.place,g.action,...g.rows.map(r=>{let n=histName(r);return n.name+' '+n.size+' '+(r.person||'')})].join(' ').toLowerCase().includes(q));
    $('histList').innerHTML=list.length?list.map(g=>histGroupHtml(g,groups.indexOf(g))).join(''):'<div class="empty">'+(q?'Ничего не найдено':'Записей пока нет')+'</div>';
    document.querySelectorAll('[data-hist-del]').forEach(b=>b.onclick=async()=>{if(adminOnly())return;let g=groups[+b.dataset.histDel];if(!confirm('Удалить из истории «'+(g.place||g.rows[0].name)+'» — '+g.action+', записей: '+g.rows.length+'? Это нельзя отменить. Остатки на складе не изменятся.'))return;b.disabled=true;
      try{await api().deleteEvents(g.rows);groups.splice(groups.indexOf(g),1);toast('Запись удалена');if($('histList'))draw()}catch(err){console.error(err);b.disabled=false;toast(errText(err))}})};
  if($('histClear'))$('histClear').onclick=clearHistoryModal;
  draw();if($('histQ'))$('histQ').oninput=draw;
}
async function clearHistoryModal(){
  if(adminOnly())return;
  show('<button class="x" id="close">×</button><h2>Очистить историю</h2><div class="empty">Считаем записи…</div>');
  let all;try{all=await api().loadAllEvents()}catch(err){console.error(err);hide();return toast(errText(err))}
  // Момент открытия: записи, появившиеся позже у других сотрудников, в список не попали и не удалятся.
  show('<button class="x" id="close">×</button><h2>Очистить историю</h2><p>Остатки, выезды, точки и задачи не изменятся. Вместе с историей обнулится статистика за удалённый период.</p><div class="field"><label>Что удалить</label><div class="seg"><label><input type="radio" name="hc" value="all" checked><span>Всю историю</span></label><label><input type="radio" name="hc" value="before"><span>До даты</span></label></div></div><div class="field" id="hcDateField" style="display:none"><label>Удалить всё раньше этого дня</label><input type="date" id="hcDate" value="'+todayISO()+'" max="'+todayISO()+'"></div><div class="retsum" id="hcSum"></div><div class="foot"><button class="action" type="button" id="hcSave" style="margin-right:auto">Скачать копию</button><button class="action" type="button" id="hcBack">Назад</button><button class="action danger" type="button" id="hcGo" style="margin:0">Удалить</button></div>');
  let mode=()=>document.querySelector('input[name=hc]:checked').value,pick=()=>{if(mode()==='all')return all;let d=$('hcDate').value;if(!d)return [];let lim=new Date(d+'T00:00:00').getTime();return all.filter(e=>e.ts&&e.ts<lim)};
  let upd=()=>{$('hcDateField').style.display=mode()==='all'?'none':'';let n=pick().length;$('hcSum').textContent='Будет удалено записей: '+n+' из '+all.length;$('hcGo').disabled=!n};
  document.querySelectorAll('input[name=hc]').forEach(r=>r.onchange=upd);$('hcDate').oninput=upd;upd();
  $('hcBack').onclick=()=>$('history').onclick();
  $('hcSave').onclick=()=>{try{let url=URL.createObjectURL(new Blob([JSON.stringify(all.map(({_doc,...e})=>e),null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='sklad-history-'+todayISO()+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);toast('Копия истории скачана')}catch(err){toast('Не удалось создать копию')}};
  $('hcGo').onclick=async()=>{let list=pick();if(!list.length||!confirm('Удалить записей истории: '+list.length+(store.mode==='cloud'?' у всех сотрудников':'')+'? Это нельзя отменить.'))return;
    $('hcGo').disabled=true;$('hcGo').textContent='Удаляем…';
    try{await api().deleteEvents(list);hide();toast('История очищена')}catch(err){console.error(err);toast(errText(err));clearHistoryModal()}};
}
$('history').onclick=async()=>{if(store.mode!=='cloud')return showHistory(db.events);show('<div class="empty">Загрузка истории…</div>');try{showHistory(await store.cloud.loadEvents())}catch(err){console.error(err);hide();toast(errText(err))}};

/* ---------- theme ---------- */
const SUN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M4.2 4.2l1.8 1.8M18 18l1.8 1.8M2 12h2.5M19.5 12H22M4.2 19.8 6 18M18 6l1.8-1.8"/></svg>';
/* ---------- нижняя панель и меню «⋯» ---------- */
const NI=d=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+d+'</svg>';
const NAV_ICONS={'Склад':NI('<path d="M3 8.5 12 4l9 4.5v10.5H3z"/><path d="M7 19v-7h10v7M7 15.5h10"/>'),
 'На выезде':NI('<path d="M2.5 6.5h11v9.5h-11zM13.5 10h4l3 3v3h-7"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>'),
 'Стационар':NI('<path d="M4 20V6l8-3 8 3v14"/><path d="M9 20v-5h6v5M8 9h2M14 9h2M8 12h2M14 12h2"/>'),
 'Ремонт':NI('<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.4 2.4-2.6-.6-.6-2.6z"/>'),
 'Точки':NI('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>')};
NAV_ICONS['Задачи']=NI('<path d="M9 4h6v3H9zM9 5.5H5.5V20h13V5.5H15"/><path d="m8.5 13.5 2.3 2.3 4.7-4.8"/>');
const NAV_SHORT={'На выезде':'Выезды'};
// Карточки с цифрами тоже переключают раздел.
[['sumStock','Склад'],['sumOut','На выезде'],['sumFixed','Стационар']].forEach(([id,sc])=>{let c=$(id).closest('.sum');c.dataset.go=sc;c.setAttribute('role','button');c.tabIndex=0;c.onclick=()=>{if(store.mode==='cloud'&&!store.itemsLoaded)return;if(screen!==sc){screen=sc;render();window.scrollTo(0,0)}}});
(function(){let tr=document.querySelector('.topright');if(!tr)return;
  let btn=document.createElement('button');btn.className='themebtn';btn.id='moreBtn';btn.type='button';btn.setAttribute('aria-label','Меню');btn.innerHTML=NI('<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>');
  let menu=document.createElement('div');menu.className='menu';menu.id='moreMenu';
  [['menuChecks','Проверки и ТО',()=>checksOverview()],['menuCalc','Калькулятор',()=>calcModal()],['menuStats','Статистика',()=>statsModal()]].forEach(([id,l,f])=>{let b=document.createElement('button');b.id=id;b.type='button';b.className='action menuitem';b.textContent=l;b.onclick=f;menu.appendChild(b)});
  menu.insertAdjacentHTML('beforeend','<div class="menusep"></div>');
  ['history','backup','restore'].forEach(id=>{let b=$(id);b.classList.add('menuitem');b.type='button';menu.appendChild(b)});
  menu.insertAdjacentHTML('beforeend','<div id="menuUser"></div>');tr.appendChild(btn);tr.appendChild(menu);
  btn.onclick=e=>{e.stopPropagation();menu.classList.toggle('open')};
  menu.onclick=e=>{if(e.target.closest('button'))menu.classList.remove('open')};
  document.addEventListener('click',e=>{if(!e.target.closest('#moreMenu'))menu.classList.remove('open')})})();

const MOON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/></svg>';
function applyTheme(t){document.documentElement.setAttribute('data-theme',t);$('themeBtn').innerHTML=t==='dark'?SUN:MOON;$('themeBtn').title=t==='dark'?'Светлая тема':'Тёмная тема';let m=document.querySelector('meta[name=theme-color]');if(m)m.content=t==='dark'?'#0e1210':'#f3f5f2'}
applyTheme(document.documentElement.getAttribute('data-theme')==='dark'?'dark':'light');
$('themeBtn').onclick=()=>{let t=document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark';applyTheme(t);try{localStorage.setItem('sklad-theme',t)}catch(err){}};

/* ---------- no connection banner ---------- */
// Без интернета общая база не сохраняет изменения — предупреждаем сразу, а не после нажатия.
(function(){let bar=document.createElement('div');bar.id='netbar';bar.className='netbar';bar.textContent='Нет связи с интернетом — выдачи и возвраты сейчас не сохранятся';document.body.appendChild(bar);
  let upd=()=>{let off=!navigator.onLine&&(store.mode==='cloud'||window.SKLAD_TEST);bar.classList.toggle('show',off);document.body.classList.toggle('offline',off)};
  window.addEventListener('online',()=>{upd();toast('Связь восстановлена')});window.addEventListener('offline',upd);upd()})();

/* ---------- start ---------- */
const cfg=window.FIREBASE_CONFIG;
if(cfg&&cfg.apiKey&&!/ВСТАВЬТЕ/.test(cfg.apiKey)){
  store.mode='cloud';render();
  initCloud(cfg).then(c=>{store.cloud=c}).catch(err=>{console.error(err);store.error='Проверьте интернет и обновите страницу.';render()});
}else{
  db=loadLocal();saveLocal();
  if(window.SKLAD_TEST){store.staff=['s1','s2','s3','s4'];store.names={s1:'Сотрудник 1',s2:'Сотрудник 2',s3:'Сотрудник 3',s4:'Сотрудник 4'}}
  render();
}
readHash();window.addEventListener('hashchange',readHash);
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&e.data.go==='tasks'){hide();goTasks()}});
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
