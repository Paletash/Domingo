(function(){
"use strict";
function key(d) {
  const f = n=>String(n).padStart(2,'0')
  return d.getFullYear()+'-'+f(d.getMonth()+1)+'-'+f(d.getDate())
}
function date(k) { return new Date(k+'T12:00:00') }
function add(k,n) { let d=date(k); d.setDate(d.getDate()+n); return key(d) }
function addMonths(k,n) {
  const d=date(k),orig=d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth()+n)
  const max=new Date(d.getFullYear(),d.getMonth()+1,0).getDate()
  d.setDate(Math.min(orig,max))
  return key(d)
}
function addSpan(baseDay,qty,unit) {
  if(unit==='days')return add(baseDay,qty)
  if(unit==='weeks')return add(baseDay,qty*7)
  if(unit==='years')return addMonths(baseDay,qty*12)
  return addMonths(baseDay,qty)
}
function goalPace(remaining,deadline,todayStr) {
  const days=daysBetween(todayStr,deadline)
  if(remaining<=0)return {done:true,expired:false,days,perDay:0,perWeek:0,perMonth:0}
  if(days<=0)return {done:false,expired:true,days,perDay:remaining,perWeek:remaining,perMonth:remaining}
  return {
    done:false,
    expired:false,
    days,
    perDay:Math.ceil(remaining/days),
    perWeek:days<=7?remaining:Math.ceil(remaining*7/days),
    perMonth:days<=30?remaining:Math.ceil(remaining*30.4375/days)
  }
}
function timeLeftText(days) {
  if(days===1)return '1 día'
  if(days<14)return days+' días'
  if(days<60)return '~'+Math.round(days/7)+' semanas ('+days+' días)'
  if(days<365)return '~'+Math.round(days/30.4375)+' meses ('+days+' días)'
  return '~'+fmt.format(Math.round(days*10/365.25)/10)+' años ('+days+' días)'
}
function sunday(k){ return add(k,(7-date(k).getDay())%7) }
function cents(s, min=0) {
  let txt=String(s).trim().replace(',','.')
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(txt)) throw Error('Escribe la cantidad sin separador de miles, con hasta dos decimales.')
  const n=Math.round(Number(txt)*100)
  if(n<min) throw Error('La cantidad debe ser mayor que cero.')
  return n
}
function signedCents(s) {
  let txt=String(s).trim().replace(/[−–—]/g,'-').replace(',','.')
  if (!/^-?\d{1,9}(?:\.\d{1,2})?$/.test(txt)) throw Error('Escribe la cantidad sin separador de miles, con hasta dos decimales (puede ser negativa).')
  const n=Math.round(Number(txt)*100)
  if(!Number.isSafeInteger(n)||Math.abs(n)>=1e11) throw Error('El importe supera el límite permitido.')
  return n
}
function fresh() {
  return {version:1,payment:20000,gas:15000,goals:[],events:[]}
}
function recent(k){return add(k,-date(k).getDay())}
function breakdown(unit,mask,gas) {
  const count=(mask&1)+((mask&2)>>1), gross=count*unit
  return {count,gross,net:gross-gas}
}
function totals(s) {
  let cash=0,saved=0,income=0,spent=0,gas=0,driveGas=0
  const byGoal=Object.fromEntries(s.goals.map(g=>[g.id,0]))
  for(const e of s.events) {
    if(e.type==='income'||e.type==='sunday'||e.type==='didi') {cash+=e.amount-e.cost-e.put; income+=e.amount;spent+=e.cost; if(e.type==='sunday')gas+=e.cost; if(e.type==='didi')driveGas+=e.drive.fuel}
    else if(e.type==='expense') {cash-=e.amount;spent+=e.amount}
    else if(e.type==='released'||e.type==='seed') cash+=e.amount
    else if(e.type==='move') cash-=e.put
    if(e.goal) byGoal[e.goal]+=e.put
    saved+=e.put
  }
  return {cash,saved,income,spent,byGoal,gas,driveGas}
}
function validate(s,today) {
  const check=(v,msg='Revisa los datos del registro.')=>{if(!v)throw Error(msg)}
  const amount=(n,min=1)=>Number.isSafeInteger(n)&&n>=min&&n<1e11
  const goodDay=k=>typeof k==='string'&&/^\d{4}-\d\d-\d\d$/.test(k)&&key(date(k))===k
  const id=v=>typeof v==='string'&&/^[a-zA-Z0-9-]{4,60}$/.test(v)
  const label=v=>typeof v==='string'&&v.trim()&&v.length<=70
  check(s.version===1&&amount(s.payment)&&s.payment<=49999999999&&amount(s.gas,0)&&Array.isArray(s.goals)&&Array.isArray(s.events))
  if(s.didiDayGoal!==undefined)check(amount(s.didiDayGoal,0))
  if(s.didiWeekGoal!==undefined)check(amount(s.didiWeekGoal,0))
  if(s.useDidiForecast!==undefined)check(typeof s.useDidiForecast==='boolean')
  const ids=new Set(),paid=new Set()
  for(let g of s.goals) {
    check(id(g.id)&&!ids.has(g.id)&&label(g.name)&&amount(g.target)&&Number.isInteger(g.icon)&&g.icon>=0&&g.icon<6&&Number.isInteger(g.rate)&&g.rate>=0&&g.rate<=100)
    if(g.deadline!==undefined)check(goodDay(g.deadline),'Revisa la fecha objetivo de la meta.')
    ids.add(g.id)
  }
  for(let e of s.events) {
    check(id(e.id)&&!ids.has(e.id)&&goodDay(e.day)&&e.day<=today&&label(e.name)&&amount(e.amount,e.type==='didi'?0:1)&&Number.isSafeInteger(e.put)&&amount(Math.abs(e.put),0))
    ids.add(e.id)
    check(e.put!==0?s.goals.some(g=>g.id===e.goal):e.goal===null)
    if(e.type==='income'||e.type==='sunday'||e.type==='didi') {
      if(e.type==='didi')checkDrive(e,check,amount)
      check(amount(e.cost,0)&&e.put>=0&&e.put<=Math.max(0,e.amount-e.cost),'Solo puedes apartar hasta el importe neto.')
    } else if(e.type==='expense'){
      check(e.put===0)
      if(e.kind!==undefined||e.scope!==undefined||e.ml!==undefined){
        check(['fuel','extra','house'].includes(e.kind)&&['personal','didi','sunday'].includes(e.scope))
        check(e.kind!=='house'||e.scope==='personal')
        check(e.scope!=='sunday'||(e.kind==='fuel'&&date(e.day).getDay()===0))
        check(e.ml===undefined||(e.kind==='fuel'&&amount(e.ml)&&e.ml<1e9))
      }
    } else if(e.type==='released'||e.type==='seed')check(e.put===0)
    else if(e.type==='move')check(Math.abs(e.put)===e.amount)
    else check(e.type==='opening'&&e.put===e.amount)
    if(e.type==='sunday') {
      check(date(e.day).getDay()===0&&[1,2,3].includes(e.mask)&&amount(e.unit)&&breakdown(e.unit,e.mask,e.cost).gross===e.amount)
      check(!paid.has(e.day),'Ese domingo ya está registrado. Ábrelo para editarlo.')
      paid.add(e.day)
    }
  }
  const t=totals(s)
  check(Number.isSafeInteger(t.cash)&&Number.isSafeInteger(t.saved))
  for(const g of s.goals) {
    check(t.byGoal[g.id]>=0,'Esta meta no tiene suficiente ahorro para ese movimiento.')
    check(t.byGoal[g.id]<=g.target,'La cantidad supera la meta. Reduce el apartado o aumenta el objetivo.')
  }
  return s
}
function didiWeeklyAverage(s,todayStr) {
  const cutoff=add(todayStr,-55),weeks=new Map()
  for(const e of s.events){
    const isDidi=e.type==='didi'||(e.type==='expense'&&e.scope==='didi')
    if(!isDidi||e.day<cutoff||e.day>todayStr)continue
    const wk=add(e.day,-((date(e.day).getDay()+6)%7))
    weeks.set(wk,(weeks.get(wk)||0)+(e.type==='expense'?-e.amount:e.amount-e.cost))
  }
  const count=weeks.size
  if(!count)return {weekly:0,weeks:0}
  let sum=0
  for(const v of weeks.values())sum+=v
  return {weekly:Math.max(0,Math.round(sum/count)),weeks:count}
}
function forecast(s,todayStr,remaining,rate,useDidi=!!s.useDidiForecast) {
  const start=s.events.some(e=>e.type==='sunday'&&e.day===todayStr)?add(todayStr,7):sunday(todayStr)
  const sunBase=Math.max(0,s.payment*2-s.gas)
  const didiAvg=useDidi?didiWeeklyAverage(s,todayStr):{weekly:0,weeks:0}
  const weekly=Math.max(0,Math.round((sunBase+didiAvg.weekly)*rate/100))
  if(remaining<=0)return {count:0,weekly,day:todayStr,didiWeekly:didiAvg.weekly,didiWeeks:didiAvg.weeks}
  if(!weekly)return {count:null,weekly,day:null,didiWeekly:didiAvg.weekly,didiWeeks:didiAvg.weeks}
  const count=Math.ceil(remaining/weekly)
  return {weekly,count,day:count<=5200?add(start,7*(count-1)):null,didiWeekly:didiAvg.weekly,didiWeeks:didiAvg.weeks}
}

const paths = {
scan:'M8 3H5q-2 0-2 2v3m0 8v3q0 2 2 2h3m8 0h3q2 0 2-2v-3m0-8V5q0-2-2-2h-3M3 12h18M8 8h8m-8 8h5',
photos:'M7 4h13q1 0 1 1v13H7zM3 8v13h14m-9-7 4-4 4 4 2-2 3 3M17 8h.1',
ticket:'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2ZM9 9h6m-6 4h4',
didi:'M4 10l2-5q.4-1 2-1h8q1.6 0 2 1l2 5m-16 0h16q2 0 2 3v4q0 1-1 1H3q-1 0-1-1v-4q0-3 2-3ZM5 14h2m10 0h2M4 18v2h3v-2m10 0v2h3v-2M2 9h2m16 0h2',
left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',
download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
home:'M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
goals:'M4 21V4c6-5 10 4 16 0v11c-6 4-10-5-16 0',
history:'M3 12a9 9 0 1 1 2 5.7M3 5v7h6m3-5v5l3 2',
settings:'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
plus:'M12 5v14M5 12h14',minus:'M5 12h14',close:'M6 6l12 12M6 18 18 6',down:'M6 9l6 6 6-6',
sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
cal:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M7 14h1m3 0h1m3 0h1M7 17h1m3 0h1',
gas:'M3 21h12M5 21V5q0-2 2-2h5q2 0 2 2v16M5 10h9m0 3h1q2 0 2 2v2a2 2 0 0 0 4 0V8l-4-4m4 7h-1q-2 0-2-2V6',
wallet:'M20 9V7H6q-4-1-1-3l13-2v5M3 5v13q0 2 2 2h15v-5m1-4h-5a2 2 0 0 0 0 4h5Z',
check:'M4 13l5 5L20 6',
coins:'M17 9A7 7 0 1 1 3 9a7 7 0 1 1 14 0m4 0a8 8 0 0 1-10 12M10 6v6m-2 0h4',
dollar:'M16 7c0-4-9-4-9 1 0 4 10 3 10 8 0 5-10 5-10 1m5-15v20',
moto:'M8 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0m14 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0M5 16h7l4-7H9l-4 7M3 8h4l5 8m7 0-4-11h-3',
trip:'M3 12l7-3V5c0-4 4-4 4 0v4l7 3v3l-7-2v5l2 2v2l-4-1-4 1v-2l2-2v-5l-7 2z',
laptop:'M4 16V5h16v11m-16 0-2 3h20l-2-3z',
study:'M2 9l10-5 10 5-10 5zM6 12v5q6 5 12 0v-5m4-3v8',
edit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
delete:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-7 5v5m3-5v5',
chart:'M4 20V5m0 15h17M8 16v-3m5 3V8m5 8V4',
cash:'M3 6h18v12H3ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0M6.5 9.5h.01M17.5 14.5h.01',
card:'M3 6q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2ZM3 10h18M7 15h4',
eye:'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Zm10-3a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
eyeOff:'M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M9.9 5.2A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-3.4 4.4M6.6 6.6A17.8 17.8 0 0 0 2 12s3.6 7 10 7a10.4 10.4 0 0 0 4.8-1.2',
moon:'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z',
search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm10 17-4.4-4.4',
target:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 4a1 1 0 1 0 0 2 1 1 0 0 0 0-2',
shield:'M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6l7-3Zm-2.5 9.2 1.8 1.8 3.7-4',
sync:'M20 11a8 8 0 0 0-14.5-4.5L3 9m0-5v5h5M4 13a8 8 0 0 0 14.5 4.5L21 15m0 5v-5h-5',
pig:'M7 6c3-2 7-2 10 0l4-2-1 5 2 2v5h-3l-2 4h-3v-2H9v2H6l-1-4C1 14 2 9 7 6M4 10Q1 11 1 8m14 2h1m-8-2h3'
}
function i(name,n=20){return '<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>'}



const $=s=>document.querySelector(s), main=$('#main'), dialog=$('#dialog'), form=$('#form')
const fmt=new Intl.NumberFormat('es-MX',{minimumFractionDigits:0,maximumFractionDigits:2})
const withCents=new Intl.NumberFormat('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2})
const themeKey='domingo-theme',privacyKey='domingo-privacy',backupKey='domingo-backup',cloudKey='domingo-cloud'
let themeMode='auto',privacyOn=false,syncTimer=null,syncing=false
let cloud={key:'',rev:'',lastSync:'',auto:true,pending:false,lastError:''}
try{const tm=localStorage.getItem(themeKey);if(['auto','light','dark'].includes(tm))themeMode=tm}catch{}
try{privacyOn=localStorage.getItem(privacyKey)==='1'}catch{}
try{
 const cv=JSON.parse(localStorage.getItem(cloudKey)||'{}')
 if(cv&&typeof cv==='object')cloud={key:typeof cv.key==='string'?cv.key:'',rev:typeof cv.rev==='string'?cv.rev:'',lastSync:typeof cv.lastSync==='string'?cv.lastSync:'',auto:cv.auto!==false,pending:!!cv.pending,lastError:typeof cv.lastError==='string'?cv.lastError:''}
}catch{}
function saveCloudMeta(){try{localStorage.setItem(cloudKey,JSON.stringify(cloud))}catch{}}
function syncLabel(iso){
 if(!iso)return ''
 const d=new Date(iso)
 if(Number.isNaN(d.getTime()))return ''
 return d.toLocaleString('es-MX',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).replace(/\./g,'')
}
function cloudStateInfo(){
 if(!cloud.key)return {state:'off',text:'No conectado'}
 if(syncing)return {state:'pending',text:'Sincronizando…'}
 if(cloud.lastError)return {state:'error',text:cloud.lastError}
 if(cloud.pending)return {state:'pending',text:'Cambios pendientes de subir'}
 if(cloud.lastSync)return {state:'ok',text:'Sincronizado · '+syncLabel(cloud.lastSync)}
 return {state:'ok',text:'Conectado'}
}
function refreshCloudBox(){
 const info=cloudStateInfo()
 const st=$('#cloudStatus')
 if(st){st.dataset.state=info.state;st.textContent=info.text}
 const sb=$('#syncBtn')
 if(sb){
  const label=cloud.key?'Sincronizar entre dispositivos · '+info.text:'Conectar respaldo en la nube'
  sb.dataset.sync=syncing?'busy':info.state
  sb.disabled=syncing
  sb.setAttribute('aria-label',label)
  sb.title=label
 }
}
function cloudErrMsg(status,body){
 if(status===401)return 'Clave de respaldo incorrecta.'
 if(status===503||status===404)return 'El respaldo en la nube solo funciona cuando Domingo está desplegado en Cloudflare Workers con KV configurado.'
 if(status===413)return 'El respaldo supera el límite permitido (5 MB).'
 return body?.message||'No se pudo comunicar con la nube.'
}
async function cloudReq(method,payload,keyOverride){
 const token=keyOverride??cloud.key
 const res=await fetch('/api/sync',{
  method,
  headers:{Authorization:'Bearer '+token,...(payload!==undefined?{'Content-Type':'application/json'}:{})},
  body:payload!==undefined?JSON.stringify(payload):undefined,
  cache:'no-store'
 })
 let body=null
 try{body=await res.json()}catch{}
 return {status:res.status,ok:res.ok,body}
}
function cloudConflictSheet(current){
 const when=syncLabel(current?.updatedAt)||'fecha desconocida'
 openSheet('Conflicto con la nube',`
 <p>Se encontraron cambios más recientes en la nube (${esc(when)}).</p>
 <div class="box">${pair('En este dispositivo',s.goals.length+' metas · '+s.events.length+' mov.')}${pair('En la nube',(current?.goalsCount??0)+' metas · '+(current?.eventsCount??0)+' mov.')}</div>
 <p class="hint">Elige si deseas restaurar la copia de la nube o reemplazarla con los datos de este dispositivo.</p>
 ${btn('cloudPull','Restaurar de la nube','download','primary full')}
 ${btn('cloudForcePush','Sobrescribir la nube','','danger full')}`)
}
async function cloudPush({silent=false,force=false}={}){
 if(!cloud.key||syncing)return
 if(typeof navigator!=='undefined'&&navigator.onLine===false){
  cloud.pending=true;cloud.lastError='Sin conexión. Se subirá al volver internet.'
  saveCloudMeta();refreshCloudBox()
  if(!silent)toast('Sin conexión. Se subirá al volver internet.')
  return
 }
 syncing=true;refreshCloudBox()
 try{
  const {status,ok,body}=await cloudReq('PUT',{data:s,baseRev:cloud.rev||undefined,force})
  if(ok&&body?.rev){
   cloud.rev=body.rev;cloud.lastSync=body.updatedAt||new Date().toISOString()
   cloud.pending=false;cloud.lastError=''
   saveCloudMeta();markBackedUp()
   if(!dialog.open)render()
   if(!silent)toast('Respaldo subido a la nube')
  }else if(status===409){
   cloud.pending=true;cloud.lastError='Hay cambios más recientes en la nube.'
   saveCloudMeta()
   if(silent)toast('Hay una copia más reciente en la nube. Revisa Ajustes.')
   else cloudConflictSheet(body?.current)
  }else{
   const msg=cloudErrMsg(status,body)
   cloud.lastError=msg
   if(status>=500||status===0)cloud.pending=true
   saveCloudMeta()
   if(!silent)error(Error(msg))
  }
 }catch{
  cloud.pending=true;cloud.lastError='No se pudo conectar. Se reintentará al volver internet.'
  saveCloudMeta()
  if(!silent)toast('No se pudo conectar con la nube.')
 }finally{
  syncing=false;refreshCloudBox()
 }
}
function scheduleCloudSync(){
 if(!cloud.key)return
 cloud.pending=true;saveCloudMeta();refreshCloudBox()
 if(!cloud.auto)return
 clearTimeout(syncTimer)
 syncTimer=setTimeout(()=>{cloudPush({silent:true})},800)
}
async function cloudSync(){
 if(!cloud.key){settings();$('#cloudKeyInput')?.focus?.();return}
 if(syncing)return
 if(typeof navigator!=='undefined'&&navigator.onLine===false){
  toast('Sin conexión a internet.');return
 }
 clearTimeout(syncTimer)
 syncing=true;refreshCloudBox()
 try{
  const {status,ok,body}=await cloudReq('GET')
  if(!ok){
   const msg=cloudErrMsg(status,body)
   cloud.lastError=msg;saveCloudMeta()
   toast(msg);return
  }
  if(!body?.exists){
   syncing=false
   await cloudPush({silent:false,force:true})
   return
  }
  if(body.rev===cloud.rev){
   if(cloud.pending||JSON.stringify(s)!==JSON.stringify(body.data)){
    syncing=false
    await cloudPush({silent:false,force:false})
   }else{
    cloud.lastSync=body.updatedAt||cloud.lastSync;cloud.lastError=''
    saveCloudMeta();toast('Ya estás al día')
   }
   return
  }
  const remote=validate(body.data,today())
  if(JSON.stringify(s)===JSON.stringify(remote)){
   cloud.rev=body.rev;cloud.lastSync=body.updatedAt||''
   cloud.pending=false;cloud.lastError=''
   saveCloudMeta();markBackedUp()
   toast('Ya estás al día');return
  }
  if(!cloud.pending&&(cloud.rev||(!s.events.length&&!s.goals.length))){
   save(remote,'Sincronizado desde la nube',{skipSync:true})
   cloud.rev=body.rev;cloud.lastSync=body.updatedAt||''
   cloud.pending=false;cloud.lastError=''
   saveCloudMeta();markBackedUp()
   return
  }
  cloud.pending=true;cloud.lastError='Hay cambios en ambos dispositivos.'
  saveCloudMeta()
  cloudConflictSheet({rev:body.rev,updatedAt:body.updatedAt,eventsCount:body.eventsCount??remote.events.length,goalsCount:body.goalsCount??remote.goals.length})
 }catch{
  cloud.lastError='No se pudo conectar con la nube.';saveCloudMeta()
  toast('No se pudo conectar con la nube.')
 }finally{
  syncing=false;refreshCloudBox()
 }
}
async function cloudPull(){
 if(!cloud.key||syncing)return
 syncing=true;refreshCloudBox()
 try{
  const {status,ok,body}=await cloudReq('GET')
  if(!ok){
   const msg=cloudErrMsg(status,body)
   cloud.lastError=msg;saveCloudMeta()
   error(Error(msg));return
  }
  if(!body?.exists){toast('Aún no hay ningún respaldo guardado en la nube.');return}
  const next=validate(body.data,today())
  const rev=body.rev||'',updatedAt=body.updatedAt||''
  openSheet('Restaurar de la nube',`
  <div class="box">${pair('Último guardado',esc(syncLabel(updatedAt)||'—'))}${pair('Metas en la nube',String(body.goalsCount??next.goals.length))}${pair('Movimientos en la nube',String(body.eventsCount??next.events.length))}</div>
  <p class="hint">Se reemplazarán tus registros locales actuales (${s.goals.length} metas y ${s.events.length} movimientos) con la copia de Cloudflare.</p>`,'Restaurar respaldo',()=>{
   save(next,'Respaldo restaurado de la nube',{skipSync:true})
   cloud.rev=rev;cloud.lastSync=updatedAt;cloud.pending=false;cloud.lastError=''
   saveCloudMeta();markBackedUp()
  })
 }catch{
  error(Error('No se pudo conectar con la nube.'))
 }finally{
  syncing=false;refreshCloudBox()
 }
}
async function cloudConnect(){
 const raw=($('#cloudKeyInput')?.value||'').trim()
 if(raw.length<6)throw Error('Escribe una clave de al menos 6 caracteres.')
 syncing=true;refreshCloudBox()
 try{
  const {status,ok,body}=await cloudReq('GET',undefined,raw)
  if(!ok)throw Error(cloudErrMsg(status,body))
  cloud={key:raw,rev:'',lastSync:'',auto:true,pending:false,lastError:''}
  if(body?.exists){
   const next=validate(body.data,today())
   const rev=body.rev||'',updatedAt=body.updatedAt||''
   cloud.rev=rev;cloud.lastSync=updatedAt;saveCloudMeta()
   openSheet('Nube conectada',`
   <div class="box">${pair('Copia en la nube',esc(syncLabel(updatedAt)||'—'))}${pair('En la nube',(body.goalsCount??next.goals.length)+' metas · '+(body.eventsCount??next.events.length)+' mov.')}${pair('En este dispositivo',s.goals.length+' metas · '+s.events.length+' mov.')}</div>
   <p class="hint">Ya hay un respaldo en Cloudflare. Puedes restaurarlo ahora o conservar los datos de este dispositivo.</p>
   ${btn('cloudPull','Restaurar de la nube','download','primary full')}
   ${btn('close','Conservar mis datos locales','','plain full')}`)
  }else{
   saveCloudMeta()
   syncing=false
   await cloudPush({force:true,silent:false})
   if(dialog.open)settings()
  }
 }catch(err){
  error(err instanceof Error?err:Error('No se pudo conectar con la nube.'))
 }finally{
  syncing=false;refreshCloudBox()
 }
}
function resolvedTheme(){
 return themeMode==='dark'||(themeMode==='auto'&&!!window.matchMedia?.('(prefers-color-scheme: dark)').matches)?'dark':'light'
}
function applyTheme(){
 document.documentElement.dataset.theme=themeMode
 const meta=$('#themeColor')
 if(meta)meta.content=resolvedTheme()==='dark'?'#131d19':'#ffffff'
}
function loadBackupMeta(){
 try{const v=JSON.parse(localStorage.getItem(backupKey)||'{}');return {at:typeof v.at==='string'?v.at:'',count:Number.isInteger(v.count)?v.count:0,snoozedUntil:typeof v.snoozedUntil==='string'?v.snoozedUntil:''}}catch{return {at:'',count:0,snoozedUntil:''}}
}
function saveBackupMeta(v){try{localStorage.setItem(backupKey,JSON.stringify(v))}catch{}}
function markBackedUp(){saveBackupMeta({at:today(),count:s.events.length,snoozedUntil:''})}
function snoozeBackup(){const m=loadBackupMeta();m.snoozedUntil=add(today(),7);saveBackupMeta(m)}
function daysBetween(a,b){return Math.round((date(b)-date(a))/86400000)}
function needsBackup(){
 if(s.events.length<10)return false
 const m=loadBackupMeta()
 if(m.snoozedUntil&&today()<m.snoozedUntil)return false
 if(!m.at)return true
 return daysBetween(m.at,today())>=14||s.events.length-(m.count||0)>=15
}
function backupBanner(){
 if(!needsBackup())return ''
 const m=loadBackupMeta()
 return `<section class="card backup-banner">${stamp('shield','gold')}<div class="backup-copy"><b>Respalda tus datos</b><small>${m.at?'Último respaldo: '+nice(m.at,true):'Aún no has exportado una copia de tus registros.'}</small></div><div class="backup-actions">${btn('export','Exportar','','soft')}${btn('snoozeBackup','Luego','','plain')}</div></section>`
}
const money=n=>privacyOn?'••••':(n<0?'−':'')+'$'+(n%100?withCents:fmt).format(Math.abs(n)/100)
const dec=n=>String(n/100),today=()=>key(new Date())
const nice=(k,full=false)=>date(k).toLocaleDateString('es-MX',{day:'numeric',month:'short',...(full||k.slice(0,4)!==today().slice(0,4)?{year:'numeric'}:{})}).replace(/\./g,'')
const uid=()=>globalThis.crypto?.randomUUID?.() || [Date.now().toString(36),Math.random().toString(36).slice(2)].join('-')
const esc=s=>String(s).replace(/\&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
const clone=s=>JSON.parse(JSON.stringify(s))
const icons=['goals','moto','dollar','trip','laptop','study'], labels=['Bandera','Moto','Dinero','Viaje','Computadora','Estudios']
const driveIncome={fare:'Viajes sin desglose',cash:'Efectivo',app:'Tarjeta',tip:'Propinas',bonus:'Bonos'}
const driveCosts={fee:'Comisión',tax:'Retenciones',fuel:'Gasolina',toll:'Casetas',other:'Otros gastos'}
const driveFields={...driveIncome,...driveCosts}
const driveSum=(v,group)=>Object.keys(group).reduce((n,k)=>n+v[k],0)
function checkDrive(e,check,amount){
 const v=e.drive
 check(v&&typeof v==='object'&&!Array.isArray(v)&&typeof v.split==='boolean')
 check(Object.keys(driveFields).every(k=>amount(v[k],0)))
 check(v.split?v.fare===0:v.cash===0&&v.app===0)
 if(v.scan!=null)guardScan(v.scan,check,amount)
 check(Number.isInteger(v.trips)&&v.trips>=0&&v.trips<=9999&&amount(v.hours,0)&&v.hours<=2400&&amount(v.km,0)&&v.km<=999999)
 check(e.amount===driveSum(v,driveIncome)&&e.cost===driveSum(v,driveCosts)&&e.amount+e.cost>0,'Registra al menos un ingreso o un gasto de DiDi.')
}
function drivePayment(e){
 if(e.type!=='didi')return {known:false,cash:0,card:0,unsplit:0}
 const d=e.drive,didiNet=e.amount-d.fee-d.tax
 if(d.scan){
  if(d.scan.cash!=null&&d.scan.online!=null)return {known:true,cash:d.scan.cash,card:d.scan.online,unsplit:0}
  return {known:false,cash:0,card:0,unsplit:didiNet}
 }
 if(d.split){
  if(!e.amount&&!d.fee&&!d.tax)return {known:false,cash:0,card:0,unsplit:0}
  return {known:true,cash:d.cash,card:d.app+d.tip+d.bonus-d.fee-d.tax,unsplit:0}
 }
 return {known:false,cash:0,card:0,unsplit:didiNet}
}
function driveStats(events){
 const t={amount:0,cost:0,put:0,trips:0,hours:0,minutes:0,km:0,partial:{},by:{},pay:{cash:0,card:0,total:0,unsplit:0,knownCount:0,unsplitCount:0,hasData:false}}
 for(const k of Object.keys(driveFields))t.by[k]=0
 for(const e of events){
  if(forDrive(e)){
   t.cost+=e.amount;t.by[e.kind==='fuel'?'fuel':'other']+=e.amount
   continue
  }
  t.amount+=e.amount;t.cost+=e.cost;t.put+=e.put
  const pay=drivePayment(e)
  if(pay.known){t.pay.cash+=pay.cash;t.pay.card+=pay.card;t.pay.knownCount++}
  else if(e.amount||e.drive.fee||e.drive.tax){t.pay.unsplit+=pay.unsplit;t.pay.unsplitCount++}
  const scan=e.drive.scan
  t.minutes+=scan?.minutes&&Math.round(scan.minutes*100/60)===e.drive.hours?scan.minutes:e.drive.hours*.6
  for(const k of ['trips','hours','km']){
   t[k]+=e.drive[k]
   if((k!=='trips'||e.drive.scan)&&!e.drive[k])t.partial[k]=true
  }
  for(const k of Object.keys(driveFields))t.by[k]+=e.drive[k]
 }
 t.net=t.amount-t.cost
 t.pay.total=t.pay.cash+t.pay.card
 t.pay.hasData=t.pay.knownCount>0
 return t
}
const tripsText=n=>fmt.format(n)+(n===1?' viaje':' viajes')
const countText=t=>!t.partial.trips?tripsText(t.trips):t.trips?tripsText(t.trips)+' o más':'Viajes sin conteo'
const driveRate=(t,k)=>!t[k]||t.partial[k]?'—':money(Math.round(t.net*(k==='trips'?1:k==='hours'?60:100)/(k==='hours'?t.minutes:t[k])))
const driveRanges={day:'Día',week:'Semana',month:'Mes',all:'Todo'}
let driveRange='week',driveAnchor=null
function drivePeriod(mode,anchor){
 let start=anchor,end=anchor,label=nice(anchor,true)
 if(mode==='week'){
  start=add(anchor,-((date(anchor).getDay()+6)%7));end=add(start,6)
  label=nice(start)+' – '+nice(end,true)
 }else if(mode==='month'){
  start=anchor.slice(0,7)+'-01'
  const d=date(start);d.setMonth(d.getMonth()+1);end=add(key(d),-1)
  label=dTitle(date(start).toLocaleDateString('es-MX',{month:'long',year:'numeric'}))
 }else if(mode==='all')return {start:'',end:'9999-12-31',label:'Todo el historial'}
 return {start,end,label}
}
const dTitle=str=>str[0].toUpperCase()+str.slice(1)
function driveList(p){
 return s.events.filter(e=>(e.type==='didi'||forDrive(e))&&e.day>=p.start&&e.day<=p.end).reverse().sort((a,b)=>b.day.localeCompare(a.day))
}
function changeDrivePeriod(dir){
 const p=drivePeriod(driveRange,driveAnchor||today())
 if(dir>0&&p.end>=today()||driveRange==='all')return
 const next=dir<0?add(p.start,-1):add(p.end,1)
 driveAnchor=drivePeriod(driveRange,next).end>=today()?null:next
 render()
}
function driveLines(d,group){
 return Object.entries(group).filter(([k])=>d[k]).map(([k,label])=>pair(label,money(d[k]))).join('')
}
function driveBreakdown(t,info){
 return `<div class="drive-lines">
 <div class="row group-title"><b>Ingresos</b><b>${money(t.amount)}</b></div>
 ${driveLines(t.by,info?{...driveIncome,fare:info.netOnly?'Neto recibido':'Viajes y ajustes'}:driveIncome)}
 <div class="row group-title"><b>Gastos y descuentos</b><b>${money(t.cost)}</b></div>
 ${driveLines(t.by,driveCosts)}
 ${pair('Ganancia neta',money(t.net),'sum'+(t.net<0?' negative':''))}
 ${t.put?pair('Apartado para metas',money(t.put))+pair('Para tu disponible',money(t.net-t.put)):''}
 </div>`
}
function drivePaymentCard(t){
 const p=t.pay
 if(!p.hasData&&!p.unsplitCount)return ''
 const head=`<div class="row">${heading('card','Efectivo y tarjeta','blue')}${p.hasData?`<strong class="pay-total ${p.total<0?'loss':''}">${money(p.total)}</strong>`:''}</div>`
 if(!p.hasData)return `<section class="card drive-payments">${head}<p class="hint">Sin desglose de efectivo y tarjeta en este periodo. Abre una jornada para dividirla por método de pago o importa tus capturas de DiDi.</p></section>`
 const showPct=p.cash>=0&&p.card>=0&&p.total>0
 const cashPct=showPct?Math.round(p.cash*100/p.total):0,cardPct=100-cashPct
 const extCost=t.cost-t.by.fee-t.by.tax
 const notes=[]
 if(p.card<0)notes.push('El saldo negativo en tarjeta refleja comisiones o retenciones descontadas de cobros en efectivo.')
 if(extCost>0)notes.push('Antes de gasolina y otros gastos del periodo ('+money(extCost)+').')
 return `<section class="card drive-payments">${head}
 <div class="pay-grid">
 <div class="pay-tile pay-cash"><div class="pay-label">${stamp('cash')}<span>Efectivo</span></div><strong class="${p.cash<0?'loss':''}">${money(p.cash)}</strong><small>${showPct?cashPct+'% del total':'Cobrado en mano'}</small></div>
 <div class="pay-tile pay-card"><div class="pay-label">${stamp('card','blue')}<span>Tarjeta</span></div><strong class="${p.card<0?'loss':''}">${money(p.card)}</strong><small>${showPct?cardPct+'% del total':p.card<0?'Saldo negativo en app':'En línea / app'}</small></div>
 </div>
 ${showPct?`<div class="pay-bar${cashPct>0&&cardPct>0?' split':''}" aria-hidden="true"><span class="pay-bar-cash" style="width:${cashPct}%"></span><span class="pay-bar-card" style="width:${cardPct}%"></span></div>`:''}
 ${p.unsplitCount>0?pair('Sin desglose ('+(p.unsplitCount===1?'1 jornada':p.unsplitCount+' jornadas')+')',money(p.unsplit),'pay-unsplit'):''}
 ${notes.length?`<p class="hint">${notes.join(' ')}</p>`:''}</section>`
}
function driveEntries(list){
 return list.map(e=>{
  if(forDrive(e))return expenseRow(e,true)
  const {value,name}=eventInfo(e),d=e.drive,pay=drivePayment(e)
  const facts=[nice(e.day,true),d.scan&&!d.trips?'Sin conteo':tripsText(d.trips),d.hours?hhmm(Math.round(d.hours*60/100)):'',d.km?(d.scan?.estimatedKm?'≈ ':'')+fmt.format(d.km/100)+' km':''].filter(Boolean)
  return `<button class="entry" data-a="event" data-id="${e.id}">${stamp('didi','tangerine')}<span class="log"><b>${name}</b><small>${facts.join(' · ')}</small>${pay.known?`<small class="pay-tags">Efectivo ${money(pay.cash)} · Tarjeta ${money(pay.card)}</small>`:''}</span><strong class="${value<0?'loss':'green'}">${money(value)}</strong>${i('right',16)}</button>`
 }).join('')
}
function driveHome(){
 const entries=driveList(drivePeriod('week',today())),t=driveStats(entries)
 return `<section class="drive-home">
 <button class="drive-shortcut" data-a="didi">${stamp('didi','tangerine')}<span><b>DiDi <span class="week-label">· Esta semana</span></b>
 <small>${entries.length?`<strong class="${t.net<0?'loss':''}">${money(t.net)}</strong> netos · ${countText(t)}`:'Consulta tus ganancias'}</small>${entries.length&&t.pay.hasData?`<small class="drive-home-pay">Efectivo <strong>${money(t.pay.cash)}</strong> · Tarjeta <strong class="${t.pay.card<0?'loss':''}">${money(t.pay.card)}</strong></small>`:''}</span>${i('right',17)}</button>
 ${btn('addDrive','Jornada','plus','drive-add')}</section>`
}
function driveTargetCard(t){
 if(driveRange!=='day'&&driveRange!=='week')return ''
 const target=driveRange==='day'?(s.didiDayGoal||0):(s.didiWeekGoal||0)
 const label=driveRange==='day'?'Meta del día':'Meta de la semana'
 if(!target)return `<div class="drive-goal-cta">${btn('driveGoals','Definir meta diaria o semanal','target','plain full')}</div>`
 const pct=Math.max(0,Math.min(100,Math.floor(t.net*100/target)))
 const done=t.net>=target
 const status=done?'¡Meta alcanzada!'+(t.net>target?' (+'+money(t.net-target)+')':''):money(t.net)+' de '+money(target)+' · Faltan '+money(target-t.net)
 return `<section class="card drive-target"><div class="row">${heading('target',label,'tangerine')}${btn('driveGoals','Editar','edit','link')}</div>
 <div class="progress"><span style="width:${pct}%"></span></div>
 <div class="row sub"><span>${status}</span><b>${pct}%</b></div></section>`
}
function driveGoalsSheet(){
 openSheet('Metas de DiDi',`<p class="hint">Define tu objetivo de ganancia neta diaria o semanal. Deja en 0 para ocultar la barra.</p>
 ${field('didiDayGoal','Meta neta diaria',dec(s.didiDayGoal||0),'0')}
 ${field('didiWeekGoal','Meta neta semanal',dec(s.didiWeekGoal||0),'0')}`,'Guardar metas',()=>{
  const n=clone(s)
  n.didiDayGoal=amt('didiDayGoal')
  n.didiWeekGoal=amt('didiWeekGoal')
  save(n,'Metas de DiDi guardadas')
 })
}
function drivePage(){
 const p=drivePeriod(driveRange,driveAnchor||today()),list=driveList(p),t=driveStats(list)
 const data=!!list.length,all=driveRange==='all'
 const partial=['hours','km'].some(k=>t[k]&&t.partial[k])
 const measure=(k,suffix)=>t[k]?fmt.format(t[k]/100)+suffix+(t.partial[k]?'*':''):'Sin dato'
 const hasOther=s.events.some(e=>e.type==='didi'||forDrive(e)),count=list.filter(e=>e.type==='didi').length
 return `<section class="drive-top">
 <div class="row drive-heading">${heading('didi','Mis ingresos de DiDi','tangerine')}${btn('addDrive','Registrar jornada','plus','primary')}</div>
 <button type="button" data-a="scan" class="start-scan">${stamp('scan','tangerine')}<span><b>Importar capturas</b><small>Resumen diario y tablero de DiDi</small></span>${i('right',18)}</button>
 <div class="drive-expenses">${btn('expense','Cargar gasolina','gas','plain','fuel')}${btn('expense','Gasto extra','plus','plain','extra')}</div>
 <div class="drive-tools">
 <div class="seg" role="group" aria-label="Periodo de DiDi">${Object.entries(driveRanges).map(([k,v])=>`<button data-a="driveRange" data-id="${k}" aria-pressed="${driveRange===k}">${v}</button>`).join('')}</div>
 <div class="drive-date">${all?'':`<button aria-label="Periodo anterior" data-a="drivePrev">${i('left',18)}</button>`}<span>${p.label}</span>${all?'':`<button aria-label="Periodo siguiente" data-a="driveNext" ${p.end>=today()?'disabled':''}>${i('right',18)}</button>`}</div>
 </div></section>
 <section class="drive-summary">
 <div class="drive-hero">${driveArt()}<div class="drive-total ${Math.abs(t.net)>=1000000?'drive-large':''}"><span>Ganancia neta</span><h1 class="${t.net<0?'loss':''}">${money(t.net)} <small>MXN</small></h1>
 <p>${count===1?'1 jornada':count+' jornadas'} · ${countText(t)}</p></div>
 <div class="drive-numbers"><span>Ingresos<b>${money(t.amount)}</b></span><span>Gastos y descuentos<b>${money(t.cost)}</b></span><span>En metas<b>${money(t.put)}</b></span></div>
 </div>
 <div class="card drive-rates">${heading('chart','Rendimiento')}
 ${[['trips','Por viaje',countText(t)],['hours','Por hora',t.minutes?hhmm(Math.round(t.minutes))+(t.partial.hours?'*':''):measure('hours',' h')],['km','Por km',measure('km',' km')]].map(([k,title,n])=>`<div class="row drive-rate"><span>${title}<small>${n}</small></span><strong class="${t.net<0&&driveRate(t,k)!=='—'?'loss':''}">${driveRate(t,k)}</strong></div>`).join('')}
 ${data&&Object.keys(t.partial).length?`<p class="hint">Para ver cada promedio, anota ese dato en todas las jornadas.${partial?' * Total parcial.':''}</p>`:''}
 </div></section>
 ${driveTargetCard(t)}
 ${data?drivePaymentCard(t):''}
 ${driveInsights(list)}
 ${data?`<div class="drive-details"><section class="card">${heading('wallet','Desglose del periodo','gold')}${driveBreakdown(t)}</section>
 <section class="card history"><div class="row">${heading('history','Movimientos','stone')}${btn('csvDrive','CSV','download','link')}</div>${driveEntries(list)}</section></div>`:
 `<section class="card drive-empty">${stamp('didi','tangerine')}<div><h2>${hasOther?'Sin movimientos en este periodo':'Registra tu primera jornada'}</h2><p class="hint">${hasOther?'Puedes revisar otro periodo o agregar una jornada.':'Anota un viaje o el turno completo. La ganancia se suma a tu disponible y puedes apartar una parte para tus metas.'}</p></div>
 ${hasOther&&!all?btn('driveRange','Ver todas','','soft','all'):btn('addDrive','Registrar jornada','plus','soft')}</section>`}`
}
function driveDetail(e){
 const d=e.drive,t=driveStats([e]),pay=drivePayment(e),facts=[nice(e.day,true),d.scan&&!d.trips?'Sin conteo':tripsText(d.trips),d.hours?hhmm(Math.round(d.hours*60/100)):'',d.km?(d.scan?.estimatedKm?'≈ ':'')+fmt.format(d.km/100)+' km':''].filter(Boolean)
 openSheet(esc(e.name),`<p class="hint">${facts.join(' · ')}</p>
 ${pay.known?`<div class="pay-mini"><div class="pay-mini-item"><span>${i('cash',18)}Efectivo</span><strong class="${pay.cash<0?'loss':''}">${money(pay.cash)}</strong></div><div class="pay-mini-item"><span>${i('card',18)}Tarjeta</span><strong class="${pay.card<0?'loss':''}">${money(pay.card)}</strong></div></div>`:''}
 <div class="box drive-box">${driveBreakdown(t,d.scan)}</div>
 ${d.scan?reportBox(d.scan):''}
 ${e.goal?pair('Meta',esc(goal(e.goal).name)):''}
 ${btn('editDrive','Editar jornada','edit','primary full',e.id)}
 ${btn('remove','Eliminar jornada','delete','danger full',e.id)}`)
}
function driveExport(){
 const p=drivePeriod(driveRange,driveAnchor||today()),records=driveList(p)
 const rows=[['Fecha','Tipo','Viajes','Horas','Km',...Object.values(driveFields),'Ingresos','Gastos y descuentos','Neto','A metas','A disponible','Ganancia en efectivo','Ganancia por tarjeta','Litros','Precio por litro','Origen','Neto de captura','Efectivo de captura','En línea de captura','Duración (min)','Encuentro y destino (min)','Km estimados']]
 const decimal=n=>(n/100).toFixed(2)
 for(const e of records){
  if(forDrive(e)){
   const col=e.kind==='fuel'?'fuel':'other'
   rows.push([e.day,spendKinds[e.kind].label,'','','',...Object.keys(driveFields).map(k=>decimal(k===col?e.amount:0)),'0.00',decimal(e.amount),decimal(-e.amount),'0.00',decimal(-e.amount),'','',e.ml?e.ml/1000:'',e.ml?decimal(Math.round(e.amount*1000/e.ml)):'',...Array(7).fill('')])
   continue
  }
  const d=e.drive,pay=drivePayment(e)
  rows.push([e.day,'Jornada',d.trips,d.hours?decimal(d.hours):'',d.km?decimal(d.km):'',...Object.keys(driveFields).map(k=>decimal(d[k])),...([e.amount,e.cost,e.amount-e.cost,e.put,e.amount-e.cost-e.put].map(decimal)),pay.known?decimal(pay.cash):'',pay.known?decimal(pay.card):'','','',d.scan?'Captura':'Manual',...[d.scan?.net,d.scan?.cash,d.scan?.online].map(v=>v==null?'':decimal(v)),d.scan?.minutes??'',d.scan?.active??'',d.scan?.estimatedKm?'Sí':''])
 }
 const blob=new Blob(['\ufeff'+rows.map(r=>r.join(',')).join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'})
 downloadFile(blob,'DiDi-'+(p.start||'todo')+'.csv')
}
function downloadFile(blob,name){
 const url=URL.createObjectURL(blob),link=document.createElement('a')
 link.href=url;link.download=name;document.body.append(link);link.click();link.remove()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}

const scanTitle='Importar capturas'
function selectScans(){
 openSheet(scanTitle,`
 <div class="read-intro">
 <div class="read-example">${stamp('scan','tangerine')}<div><h3>Un día de DiDi</h3><p>En Tus ganancias, selecciona <b>Diario</b> y el total después de impuestos.</p></div></div>
 <ol class="read-steps"><li><span>1</span><div><b>Resumen del día</b><p>Incluye la fecha, el total y el desglose de viajes.</p></div></li>
 <li><span>2</span><div><b>Tablero de ganancias</b> <small>Opcional</small><p>Incluye los impuestos, las solicitudes y la duración del mismo día.</p></div></li></ol>
 <input hidden type="file" id="scanFiles" accept="image/*" multiple>
 <button type="button" class="primary full read-pick" id="selectImages">${i('photos',22)} Elegir 1 o 2 capturas</button>
 <p class="hint read-local">Las imágenes se leen en tu dispositivo. Solo se guardan los datos que confirmes.</p>
 ${btn('addDrive','Registrar manualmente','','link full')}</div>`)
 const input=$('#scanFiles')
 $('#selectImages').onclick=()=>input.click()
 input.onchange=()=>{
  const files=Array.from(input.files||[])
  input.value=''
  if(!files.length)return
  if(files.length>2)return error(Error('Selecciona una o dos imágenes de un solo día.'))
  if(files.some(f=>f.size>20*1024*1024||!f.size||!/^image\/(jpe?g|png|heic|heif|webp|avif)$/i.test(f.type)))return error(Error('Selecciona capturas de hasta 20 MB cada una, preferentemente PNG o JPG.'))
  readScans(files)
 }
}
async function prepareScan(file){
 const src=URL.createObjectURL(file)
 try{
  const img=new Image()
  await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(Error('No se pudo abrir una imagen. Prueba con una captura PNG o JPG.'));img.src=src})
  const w=img.naturalWidth,h=img.naturalHeight
  if(w<300||h<300||w*h>26000000)throw Error('Usa una captura legible de la pantalla de ganancias, sin bordes ni recortes extremos.')
  const scale=Math.min(1.8,(w>=860&&w<=1250?1:1050/w),3000/h)
  if(scale===1&&/image\/(jpe?g|png)/i.test(file.type))return new Uint8Array(await file.arrayBuffer())
  const canvas=document.createElement('canvas')
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
  const ctx=canvas.getContext('2d',{alpha:false})
  if(!ctx)throw Error('No hay memoria para procesar esta imagen. Prueba solo con el resumen.')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(img,0,0,canvas.width,canvas.height)
  const blob=await new Promise(ok=>canvas.toBlob(ok,'image/png'))
  canvas.width=canvas.height=1
  if(!blob)throw Error('No se pudo preparar la imagen. Usa PNG o JPG.')
  return new Uint8Array(await blob.arrayBuffer())
 }finally{URL.revokeObjectURL(src)}
}
async function imageId(file){
 if(!globalThis.crypto?.subtle)return ''
 const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
async function readScans(files){
 openSheet('Leyendo capturas',`<div class="scan-progress">${stamp('scan','tangerine')}<h3 id="scanStatus" role="status">Preparando el lector…</h3>
 <progress id="readerProgress" value="1" max="100" aria-label="Avance de la lectura"></progress>
 <p class="hint">Mantén Domingo abierto. Podrás corregir los datos antes de guardar.</p>${btn('close','Cancelar','','plain full')}</div>`)
 const status=$('#scanStatus'),meter=$('#readerProgress')
 let worker=null,disposed=false,timeout,fail,step=0
 const running=()=>!disposed&&status.isConnected&&dialog.open
 const abort=new Promise((_,reject)=>{fail=reject})
 const clean=()=>{
  if(disposed)return
  disposed=true;clearTimeout(timeout)
  dialog.removeEventListener('close',onClose)
  if(worker)worker.terminate().catch(()=>{})
 }
 const onClose=()=>{clean();fail(Error('Cancelado'))}
 dialog.addEventListener('close',onClose)
 const loadError='No se pudo iniciar el lector local. Abre Domingo con internet desde su enlace publicado e inténtalo de nuevo.'
 const work=async()=>{
  if(!globalThis.Tesseract||!globalThis.Worker||location.protocol==='file:')throw Error(loadError)
  const ids=[]
  for(const file of files)ids.push(await imageId(file))
  if(ids[0]&&ids[0]===ids[1])throw Error('Elegiste dos veces la misma imagen. Selecciona el resumen y, si quieres, su tablero.')
  if(!running())return
  worker=await Tesseract.createWorker('eng',1,{
   workerPath:'./lector/worker.min.js',corePath:'./lector/tesseract-core-lstm.js',langPath:'./lector',
   gzip:false,workerBlobURL:false,cacheMethod:'none',errorHandler:()=>fail(Error(loadError)),
   logger:m=>{
    if(!running())return
    if(m.status==='recognizing text')meter.value=Math.max(meter.value,12+86*(step+Math.min(1,m.progress||0)/2)/files.length)
    else if(m.status==='loading language traineddata')meter.value=8
   }
  })
  if(!running()){await worker.terminate();return}
  const pages=[]
  for(let j=0;j<files.length;j++){
   step=j;meter.value=12+86*j/files.length
   status.textContent='Leyendo imagen '+(j+1)+' de '+files.length+'…'
   const image=await prepareScan(files[j])
   if(!running())return
   const pass=async psm=>{
    await worker.setParameters({tessedit_pageseg_mode:psm,user_defined_dpi:'240'})
    const {data}=await worker.recognize(image,{},{tsv:true,text:true})
    return DomingoOCR.describe(data.tsv,today())
   }
   let p=await pass('11')
   if(!running())return
   if(p.summary||!p.board||p.minutes==null||p.trips==null||p.tax==null){
    step=j+.5
    const alt=await pass('6')
    if(!running())return
    p=DomingoOCR.blend(p,alt)
   }
   pages.push(p)
  }
  meter.value=100
  const result=DomingoOCR.combine(pages)
  result.report.source=ids[pages.findIndex(p=>p.summary&&p.net!=null)]||''
  return result
 }
 try{
  timeout=setTimeout(()=>fail(Error('La lectura tardó demasiado. Intenta primero con la captura del resumen.')),120000)
  const result=await Promise.race([work(),abort])
  if(!running()||!result)return
  const already=s.events.find(e=>e.type==='didi'&&result.report.source&&e.drive.scan?.source===result.report.source)
  clean()
  if(already)return showDuplicate(already)
  driveSheet(null,result)
 }catch(err){
  if(!running())return
  clean()
  const reason=err instanceof Error&&/^(Elige|Selecciona|No |Usa |Revisa|Falta|La lectura|Elegiste)/.test(err.message)?err.message:'No pude leer los datos. Prueba con capturas completas en PNG o JPG desde la app publicada.'
  openSheet('Revisar capturas',`<p>${esc(reason)}</p><p class="hint">No se guardó ningún movimiento.</p>${btn('scan','Elegir otras capturas','photos','primary full')}${btn('addDrive','Registrar manualmente','','plain full')}`)
 }finally{clean()}
}
function showDuplicate(e){
 openSheet('Captura ya registrada',`<div class="box">${pair('Jornada',nice(e.day,true))}${pair('Neto guardado',money(e.amount-e.cost),'sum')}</div>
 <p>Este resumen ya está en tu historial. Abre la jornada para corregirla o completar sus datos.</p>
 ${btn('event','Ver jornada','didi','primary full',e.id)}${btn('scan','Elegir otras capturas','photos','plain full')}`)
}
function guardScan(info,check,amount){
 check(info&&typeof info==='object'&&[1,2].includes(info.images)&&amount(info.net,0))
 for(const k of ['assumed','inferred','netOnly','estimatedKm'])if(info[k]!=null)check(typeof info[k]==='boolean')
 check(typeof info.source==='string'&&/^(?:[a-f0-9]{64})?$/.test(info.source))
 for(const k of ['cash','online','perKm','perTrip','perHour','refund','other']){
  if(info[k]!=null)check(Number.isSafeInteger(info[k])&&Math.abs(info[k])<1e11)
 }
 for(const k of ['minutes','active','trips'])if(info[k]!=null)check(Number.isInteger(info[k])&&info[k]>=0&&info[k]<=(k==='trips'?9999:1440))
 check(Array.isArray(info.chart)&&info.chart.length<=24)
 const hours=new Set()
 let total=0
 for(const v of info.chart){
  check(Number.isInteger(v.hour)&&v.hour>=0&&v.hour<24&&!hours.has(v.hour)&&Number.isSafeInteger(v.value)&&Math.abs(v.value)<1e11)
  hours.add(v.hour);total+=v.value
 }
 check(!hours.size||total===info.net)
}
const hhmm=n=>Math.floor(n/60)+' h '+String(n%60).padStart(2,'0')+' min'
const hourName=n=>String(n).padStart(2,'0')+':00'
function reportBox(report){
 const metrics=[['Efectivo','cash'],['Tarjeta / en línea','online'],['Reembolso','refund'],['Otro ajuste','other'],['Por kilómetro','perKm'],['Por solicitud','perTrip'],['Por hora','perHour']]
 return `<details class="drive-more scan-original"><summary>Datos de la captura ${i('down',18)}</summary><div class="drive-more-body">
 ${pair('Neto de DiDi',money(report.net))}
 ${metrics.filter(([label,k])=>report[k]!=null&&(!['refund','other'].includes(k)||report[k])).map(([label,k])=>pair(label,money(report[k]))).join('')}
 ${report.trips!=null?pair('Solicitudes',String(report.trips)):''}
 ${report.minutes!=null?pair('Duración',hhmm(report.minutes)):''}
 ${report.active!=null?pair('Al encuentro y destino',hhmm(report.active)):''}
 <p class="hint">El efectivo y el saldo en línea ya forman parte del total. Estos datos son de consulta.</p>
 ${report.chart.length?`<div class="scan-hourly"><b>Ganancias por hora del día</b>${hourlyBars(report.chart)}</div>`:''}</div></details>`
}
function hourlyBars(chart){
 const top=Math.max(1,...chart.map(v=>Math.abs(v.value)))
 return chart.slice().sort((a,b)=>a.hour-b.hour).map(v=>`<div><span>${hourName(v.hour)}</span><span class="scan-track"><span class="${v.value<0?'negative':''}" style="width:${Math.abs(v.value)*100/top}%"></span></span><b class="${v.value<0?'loss':''}">${money(v.value)}</b></div>`).join('')
}
function driveInsights(list){
 const days=new Map(),hrs=new Map()
 let valid=0
 for(const e of list){
  days.set(e.day,(days.get(e.day)||0)+(forDrive(e)?-e.amount:e.amount-e.cost))
  const info=e.drive?.scan
  if(!info?.chart?.length||info.net!==e.amount-e.drive.tax-e.drive.fee)continue
  valid++
  for(const {hour,value} of info.chart){
   const v=hrs.get(hour)||{hour,total:0,n:0}
   v.total+=value;v.n++;hrs.set(hour,v)
  }
 }
 const ranked=[...hrs.values()].map(v=>({...v,value:Math.round(v.total/v.n)})).sort((a,b)=>b.value-a.value)
 const dates=[...days].sort((a,b)=>b[0].localeCompare(a[0])).slice(0,7)
 if(!ranked.length&&dates.length<2)return ''
 const topDay=dates.length?Math.max(1,...dates.map(([,v])=>Math.abs(v))):1
 const avgDay=dates.length?Math.round(dates.reduce((a,[,v])=>a+v,0)/dates.length):0
 return `<section class="card insights">${heading('chart','Comparativo de DiDi','tangerine')}
 ${ranked.length?`<div class="best-hour">${pair('Mejor hora · '+hourName(ranked[0].hour),money(ranked[0].value))}<p class="hint">${valid>1?'Promedio por franja horaria según las gráficas disponibles.':'Según la gráfica de DiDi.'} Antes de tus gastos personales y de manejo.</p></div>`:''}
 ${dates.length>=2?`<div class="daily-bars"><div class="row daily-head"><b>Neto por día (${dates.length} días)</b><small>Promedio ${money(avgDay)}/día</small></div><div class="scan-hourly daily-chart">${dates.map(([day,val])=>`<div><span>${nice(day)}</span><span class="scan-track"><span class="${val<0?'negative':''}" style="width:${Math.abs(val)*100/topDay}%"></span></span><b class="${val<0?'loss':''}">${money(val)}</b></div>`).join('')}</div><p class="hint">Incluye los gastos de manejo registrados en DiDi.</p></div>`:''}</section>`
}


function driveSheet(old,scan){
 const base=old?.drive||scan?.values||{},t=totals(s)
 const info=scan?.report||base.scan
 const kmGuess=info?.perKm>0?Math.round(info.net*100/info.perKm):0
 const conflict=day=>s.events.find(e=>e.type==='didi'&&e.id!==old?.id&&e.day===day&&e.amount>0)
 const active=drivePeriod(driveRange,driveAnchor||today())
 const initialDay=scan?scan.day:old?.day||(page==='didi'&&active.end<today()?active.end:today())
 const val=k=>base[k]?dec(base[k]):''
 const cashField=(k,label=driveFields[k])=>field('d-'+k,label,val(k))
 const unitField=(k,label,ph)=>`<label class="field">${label}<input type="text" id="d-${k}" inputmode="decimal" autocomplete="off" maxlength="7" value="${val(k)}" placeholder="${ph}"></label>`
 const opt=(key,legend,content,opened)=>`<details class="drive-more" id="${key}" ${opened?'open':''}><summary>${legend}${i('down',18)}</summary><div class="drive-more-body">${content}</div></details>`
 const canSave=s.goals.some(g=>g.id===old?.goal||t.byGoal[g.id]<g.target)
 let isSplit=info?false:(old?!!base.split:true)
 const initName=old?.name!=='DiDi · Resumen diario'&&old?.name.startsWith('DiDi · ')?old.name.slice('DiDi · '.length):''
 openSheet(scan?'Revisa tu jornada':old?'Editar jornada de DiDi':'Nueva jornada de DiDi',`
 ${scan?`<div class="scan-head">${i('scan',20)}<span>${info.images===2?'2 capturas · 1 jornada':'Resumen diario'} · Solo en tu dispositivo</span></div>`:''}
 <div class="drive-live" aria-live="polite"><span>Ingresos<b id="d-income"></b></span><span>Gastos<b id="d-cost"></b></span><span>Neto<b id="d-net"></b></span></div>
 ${info?`<div class="scan-note">
 ${pair('Neto leído en DiDi',money(info.net))}
 ${info.minutes?`<p class="hint">${info.trips?info.trips+' solicitudes · ':''}${hhmm(info.minutes)} de duración</p>`:''}
 ${scan?`<p class="hint">${scan.warnings.map(esc).join(' ')}</p>`:''}
 </div>`:''}
 <div class="drive-fields">
 <div class="drive-two drive-when"><label class="field">Fecha<input type="date" id="d-date" value="${initialDay}" max="${today()}" required></label>
 <label class="field">Viajes<input id="d-trips" type="text" maxlength="4" inputmode="numeric" value="${base.trips??1}" placeholder="Sin dato" autocomplete="off"></label></div>
 <p class="hint" id="d-warning" hidden></p>
 ${scan?'<div id="scanClash" hidden></div>':''}
 <div class="seg drive-method" ${info?'hidden':''} role="group" aria-label="Captura de tarifas"><button type="button" id="d-split">Efectivo y tarjeta</button><button type="button" id="d-simple">Solo total</button></div>
 <div id="d-single" class="${info?'drive-two':''}">${cashField('fare',info?.netOnly?'Neto recibido':info?'Viajes antes de impuestos':'Cobro por viajes')}${info?cashField('tax',info.inferred?'Retención estimada':'Impuestos'):''}</div>
 ${info?`<div class="drive-two">${field('d-scan-cash','Efectivo',info.cash!=null?dec(info.cash):'','0.00')}<label class="field"><span>Tarjeta / en línea</span><span class="price"><span>$</span><input type="text" inputmode="text" id="d-scan-online" value="${esc(info.online!=null?dec(info.online):'')}" placeholder="Ej. 250 o -40" autocomplete="off" maxlength="13"></span></label></div><p class="hint" id="scanPayWarn" hidden></p>`:''}
 <div id="d-dual" class="drive-two">${cashField('cash')}${cashField('app')}</div>
  ${info?`<p class="hint">Los impuestos se anotan en positivo. El saldo en línea ya está incluido.</p>
 ${reportBox(info)}
 <div id="scanDiff" class="scan-diff" hidden><p id="scanDiffMsg"></p>
 <label><input type="checkbox" id="scanOverride"> Revisé la diferencia y quiero guardar mis importes.</label></div>`:'<p class="hint" id="d-method-hint">Anota lo cobrado en efectivo y por tarjeta (en la app). Si ya contaste el efectivo, no lo sumes de nuevo.</p>'}
 <div class="drive-two">${cashField('fuel')}${cashField('fee','Comisión de DiDi')}</div>
 <p class="hint">${info?'Agrega una comisión solo si la pagaste por separado.':'Deja en cero las comisiones y retenciones que DiDi ya haya descontado.'}</p>
 ${opt('d-extra','Propinas, bonos y otros gastos',`
 <div class="drive-two">${cashField('tip')}${cashField('bonus')}${info?'':cashField('tax')}${cashField('toll')}</div>
 ${cashField('other','Otros gastos del turno')}
 <p class="hint">Incluye solo extras que aún no estén en los cobros y gastos que no hayas registrado antes.</p>`,base.tip||base.bonus||(!info&&base.tax)||base.toll||base.other)}
 ${opt('d-distance','Horas, kilómetros y nota',`<div class="drive-two">${unitField('hours','Horas','Ej. 2.5')}${unitField('km','Kilómetros','Ej. 42')}</div>
 ${kmGuess>0&&kmGuess<=999999?`<button class="use-km" type="button" id="useKm">${i('chart',16)} Usar estimación de ${fmt.format(kmGuess/100)} km</button><p class="hint">Estimación con el neto y la tarifa por km de DiDi. Escribe la distancia real si la conoces.</p>`:''}
 <p class="hint">Usa horas decimales. Por ejemplo, 2.5 equivale a 2 h 30 min.</p>${textField(initName,'Ej. Turno de la tarde','Nota opcional')}`,base.hours||base.km||initName)}
 ${canSave?goalSelect(old?.goal,true)+`<div id="d-saving" hidden>
 ${field('d-put','Apartar para mi meta',dec(old?.put||0))}
 <div class="d-percent">${[25,50,100].map(n=>`<button type="button" data-pct="${n}">${n}%</button>`).join('')}</div>
 <p id="d-limit" class="hint"></p></div>`:''}
 ${pair(old?'Cambio en tu disponible':'Para tu disponible','<span id="d-available"></span>','sum')}
 </div>`,old?'Guardar cambios':scan?'Confirmar y guardar':'Guardar jornada',()=>{
  const day=$('#d-date').value
  if(!day||key(date(day))!==day||day>today())throw Error('Elige la fecha de hoy o una fecha anterior.')
  const trips=$('#d-trips').value.trim()||(info?'0':'')
  const existing=scan?conflict(day):null
  const replaceTarget=existing&&$('#scanReplace')?.checked?existing:null
  if(existing&&!replaceTarget)throw Error('Ya existe una jornada de esa fecha. Marca «Reemplazar esa jornada» o revisa la guardada.')
  if(!/^\d{1,4}$/.test(trips))throw Error('Escribe el número de viajes sin decimales.')
  const {drive,amount,cost}=readDrive()
  drive.trips=Number(trips);drive.hours=readDecimal('hours','Horas');drive.km=readDecimal('km','Kilómetros')
  if(info){
   if(amount-drive.tax-drive.fee!==info.net&&!$('#scanOverride').checked)throw Error('Revisa la diferencia con el neto leído y confirma tus importes antes de guardar.')
   drive.scan=clone(info)
   const rawCash=$('#d-scan-cash').value.trim(),rawOnline=$('#d-scan-online').value.trim()
   if(!rawCash&&!rawOnline){delete drive.scan.cash;delete drive.scan.online}
   else if(!rawCash||!rawOnline)throw Error('Completa tanto Efectivo como Tarjeta / en línea, o deja ambos vacíos.')
   else{drive.scan.cash=signedCents(rawCash);drive.scan.online=signedCents(rawOnline)}
   drive.scan.estimatedKm=drive.km>0&&$('#d-km').dataset.estimate==='yes'&&drive.km===kmGuess
  }
  if(drive.hours>2400)throw Error('Una jornada puede durar hasta 24 horas.')
  if(drive.km>999999)throw Error('Revisa los kilómetros de la jornada.')
  if(!info&&!drive.trips&&(drive.cash||drive.app||drive.fare))throw Error('Anota al menos un viaje para registrar esas tarifas.')
  if(!amount&&!cost)throw Error('Registra al menos un ingreso o un gasto de DiDi.')
  if(amount>=1e11||cost>=1e11)throw Error('El total supera el importe permitido.')
  const dest=$('#dest')?.value,put=dest?readDecimal('put','Apartado'):0
  if(put>Math.max(0,amount-cost))throw Error('El apartado supera la ganancia neta de esta jornada.')
  if(dest&&put>remaining(dest))throw Error('El apartado supera lo que falta para tu meta.')
  const note=$('#concept').value.trim()
  const e={type:'didi',id:old?.id||replaceTarget?.id||uid(),day,name:note?'DiDi · '+note:info?'DiDi · Resumen diario':'Jornada de DiDi',amount,cost,put,goal:put?dest:null,drive}
  const n=clone(s)
  if(old)n.events[n.events.findIndex(v=>v.id===old.id)]=e
  else if(replaceTarget)n.events[n.events.findIndex(v=>v.id===replaceTarget.id)]=e
  else n.events.push(e)
  const prev=driveAnchor
  if(page==='didi'&&(day<active.start||day>active.end))driveAnchor=day
  try{save(n,old?'Jornada actualizada':replaceTarget?'Jornada reemplazada · Neto '+money(amount-cost):'Jornada guardada · Neto '+money(amount-cost))}
  catch(err){driveAnchor=prev;throw err}
 })
 function readDecimal(k,title){
  const el=$('#d-'+k)
  try{return el.value.trim()?cents(el.value):0}
  catch{throw Error('Revisa «'+title+'». Usa un importe positivo o cero y hasta dos decimales.')}
 }
 function readDrive(){
  const drive={split:isSplit}
  for(const [k,title] of Object.entries(driveFields)){
   const hidden=isSplit?k==='fare':k==='cash'||k==='app'
   drive[k]=hidden?0:readDecimal(k,title)
  }
  return {drive,amount:driveSum(drive,driveIncome),cost:driveSum(drive,driveCosts)}
 }
 function replacingEvent(){return scan&&$('#scanReplace')?.checked?conflict($('#d-date').value):null}
 function prevEvent(){return old||replacingEvent()}
 function remaining(id){const p=prevEvent();return goal(id).target-t.byGoal[id]+(p?.goal===id?p.put:0)}
 function warn(){
  const day=$('#d-date').value,other=s.events.filter(e=>e.day===day&&e.id!==old?.id)
  const messages=[]
  const paid=separateCosts(day,'didi')
  if(paid.total)messages.push('Ya descontaste por separado '+[paid.fuel?money(paid.fuel)+' de gasolina':'',paid.extra?money(paid.extra)+' de otros gastos':''].filter(Boolean).join(' y ')+'. No repitas esos importes aquí. El neto de arriba corresponde solo a esta jornada.')
  if(other.some(e=>e.type==='sunday'))messages.push('Ya registraste Mi domingo en esta fecha. Evita repetir cobros o gasolina.')
  if(!scan&&other.some(e=>e.type==='didi'))messages.push('Ya hay otra jornada de DiDi este día. Agrega solo viajes nuevos.')
  if(scan){
   const duplicate=conflict(day)
   const box=$('#scanClash')
   const submitBtn=form.querySelector('.go')
   box.hidden=!duplicate
   if(duplicate){
    box.innerHTML=`<p>Ya hay una jornada el ${nice(duplicate.day,true)} (neto ${money(duplicate.amount-duplicate.cost)}).</p><label class="clash-replace"><input type="checkbox" id="scanReplace"> Reemplazar esa jornada con esta captura</label>${btn('event','Ver jornada guardada','didi','white full',duplicate.id)}`
    submitBtn.disabled=true
    submitBtn.textContent='Confirmar y guardar'
    $('#scanReplace').onchange=()=>{
     const on=$('#scanReplace').checked
     submitBtn.disabled=!on
     submitBtn.textContent=on?'Reemplazar y guardar':'Confirmar y guardar'
     live()
    }
   }else{
    box.innerHTML=''
    submitBtn.disabled=false
    submitBtn.textContent='Confirmar y guardar'
   }
  }
  $('#d-warning').textContent=messages.join(' ');$('#d-warning').hidden=!messages.length
 }
 let pct=null
 function live(){
  const dest=$('#dest')?.value
  if(canSave)$('#d-saving').hidden=!dest
  let net
  try{
   const {amount,cost,drive}=readDrive()
   net=amount-cost
   if(info){
    const readNet=amount-drive.tax-drive.fee
    $('#scanDiff').hidden=readNet===info.net
    if($('#scanDiff').dataset.net!==String(readNet))$('#scanOverride').checked=false
    $('#scanDiff').dataset.net=String(readNet)
    $('#scanDiffMsg').textContent='El desglose da '+money(readNet)+' antes de gasolina, casetas y otros gastos. DiDi muestra '+money(info.net)+'. Revisa los importes.'
    const warnEl=$('#scanPayWarn'),rc=$('#d-scan-cash').value.trim(),ro=$('#d-scan-online').value.trim()
    if(rc&&ro){
     try{
      const sc=signedCents(rc),so=signedCents(ro)
      if(sc+so!==readNet){warnEl.textContent='Efectivo + Tarjeta ('+money(sc+so)+') no coincide con el neto de DiDi ('+money(readNet)+'). Revisa los importes si hubo un error de lectura.';warnEl.hidden=false}
      else warnEl.hidden=true
     }catch{warnEl.hidden=true}
    }else warnEl.hidden=true
   }
   $('#d-income').textContent=money(amount);$('#d-cost').textContent=money(cost)
   $('#d-net').textContent=money(net);$('#d-net').classList.toggle('loss',net<0)
  }catch{
   for(const k of ['income','cost','net','available'])$('#d-'+k).textContent='—'
   return
  }
  if(dest){
   const cap=Math.min(remaining(dest),Math.max(0,net))
   if(pct!==null)$('#d-put').value=dec(Math.min(cap,Math.max(0,Math.round(net*pct/100))))
   $('#d-limit').textContent='Puedes apartar hasta '+money(cap)+' de esta jornada.'
   for(const b of form.querySelectorAll('[data-pct]'))b.setAttribute('aria-pressed',String(pct===Number(b.dataset.pct)))
  }
  try{
   const put=dest?readDecimal('put','Apartado'):0,prevEv=prevEvent()
   const available=net-put-(prevEv?prevEv.amount-prevEv.cost-prevEv.put:0)
   $('#d-available').textContent=money(available)
   $('#d-available').classList.toggle('loss',available<0)
  }catch{$('#d-available').textContent='—'}
 }
 function method(v){
  isSplit=v;$('#d-single').hidden=v;$('#d-dual').hidden=!v
  $('#d-simple').setAttribute('aria-pressed',String(!v));$('#d-split').setAttribute('aria-pressed',String(v))
  if(!info&&$('#d-method-hint'))$('#d-method-hint').textContent=v?'Anota lo cobrado en efectivo y por tarjeta (en la app). Si ya contaste el efectivo, no lo sumes de nuevo.':'Registra un viaje o el turno completo sin separar efectivo y tarjeta.'
  live()
 }
 $('#d-simple').onclick=()=>method(false);$('#d-split').onclick=()=>method(true)
 $('#d-date').onchange=warn
 for(const k of Object.keys(driveFields))$('#d-'+k).oninput=live
 if(info){$('#d-scan-cash').oninput=live;$('#d-scan-online').oninput=live}
 if(canSave){
  $('#dest').onchange=()=>{pct=null;$('#d-put').value='0';live()}
  $('#d-put').oninput=()=>{pct=null;live()}
  for(const b of form.querySelectorAll('[data-pct]'))b.onclick=()=>{pct=+b.dataset.pct;live()}
 }
 if(info?.estimatedKm)$('#d-km').dataset.estimate='yes'
 if($('#useKm'))$('#useKm').onclick=()=>{$('#d-km').value=dec(kmGuess);$('#d-km').dataset.estimate='yes';$('#useKm').textContent='Distancia estimada aplicada'}
 $('#d-km').oninput=()=>{$('#d-km').dataset.estimate='no';if($('#useKm'))$('#useKm').textContent='Usar estimación de '+fmt.format(kmGuess/100)+' km'}
 method(isSplit);warn()
}

function driveArt(){
 return '<img class="drive-art" src="./didi-hero.jpg" width="480" height="260" alt="" decoding="async">'
}

const storage='domingo-mx.v1'
let s=fresh(),last=null,locked=false,page='home',week=recent(today()),historyMonth='',draft,handler,timer
try{
 last=localStorage.getItem(storage)
 if(last) s=validate(JSON.parse(last),today())
} catch {locked=true}
const goal=id=>s.goals.find(g=>g.id===id)
const sunRecord=()=>s.events.find(e=>e.type==='sunday'&&e.day===week)
function reset(){
 const r=sunRecord(),charged=separateCosts(week,'sunday').fuel
 draft={mask:r?.mask??3,unit:r?.unit??s.payment,gas:dec(r?.cost??(charged?0:s.gas))}
}
function toast(msg){
 const t=$('#toast');t.textContent=msg;t.classList.add('shown')
 clearTimeout(timer);timer=setTimeout(()=>t.classList.remove('shown'),3500)
}
function save(next,msg,opts={}){
 validate(next,today())
 if(locked)throw Error('Activa el almacenamiento del navegador o recupera tu respaldo en Ajustes.')
 if(localStorage.getItem(storage)!==last)throw Error('Hay cambios en otra ventana. Recarga la página para verlos.')
 const str=JSON.stringify(next)
 localStorage.setItem(storage,str)
 last=str;s=next;dialog.close();reset();render();toast(msg)
 if(!opts.skipSync)scheduleCloudSync()
}
function tab(next){page=next;historyMonth='';historyQuery='';historyFilter='all';dialog.close();render();window.scrollTo(0,0)}
function btn(a,txt,ic='',cl='primary',id=''){
 return `<button type="button" class="${cl}" data-a="${a}" data-id="${id}">${ic?i(ic):''}${txt}</button>`
}
const stamp=(ic,cl='')=>`<span class="stamp ${cl}">${i(ic,22)}</span>`
const heading=(ic,txt,cl='')=>`<div class="title">${stamp(ic,cl)}<h2>${txt}</h2></div>`
const field=(id,name,value,ph='0',extra='')=>`<label class="field"><span>${name}</span><span class="price"><span>$</span><input type="text" inputmode="decimal" id="${id}" value="${esc(value)}" placeholder="${ph}" autocomplete="off" maxlength="12" ${extra}></span></label>`
const amt=(id,min=0)=>cents($('#'+id).value,min)
const pair=(a,b,cl='')=>`<div class="pair ${cl}"><span>${a}</span><strong>${b}</strong></div>`
function hero(t){
 return `<section class="hero"><div class="sky"></div><div class="balance"><span class="balance-title">${i('wallet',21)} Disponible para gastar</span>
 <h1 class="${Math.abs(t.cash)>99999999?'smaller':''}">${money(t.cash)} <small>MXN</small></h1>
 <div class="savings">En metas <strong>${money(t.saved)}</strong></div>
 <div class="actions">${btn('income','Ingreso extra','plus')}${btn('expense','Gasto','minus','white')}${btn('move','Apartar','pig','white')}</div></div></section>`
}
function sundayPanel(){
 const d=breakdown(draft.unit,draft.mask,0)
 const r=sunRecord(),charged=separateCosts(week,'sunday').fuel
 return `<section class="card sunday">
 <div class="row">${heading('sun','Mi domingo','gold')}<button type="button" class="datebtn" data-a="date">${i('cal',17)}${nice(week)}${i('down',16)}</button></div>
 <div class="checks">${[1,2].map(slot=>`<button type="button" class="payment" aria-pressed="${!!(draft.mask&slot)}" data-a="payment" data-id="${slot}"><span class="tick">${i('check',17)}</span><span>Pago ${slot}<strong>${money(draft.unit)}</strong></span></button>`).join('')}</div>
 <div class="gross">${pair('Ingreso bruto',money(d.gross))}</div>
 <div class="fuel">${field('gas',i('gas',19)+(charged?' Gasolina adicional':' Gasolina del día'),draft.gas)}</div>
 ${charged?`<p class="hint gas-paid">Ya descontaste ${money(charged)} en cargas de Mi domingo. No vuelvas a sumarlas aquí.</p>`:''}
 <div class="net"><span>Te quedan</span><strong id="netval"></strong></div>
 <button class="primary full" data-a="sunday" id="reg">${r?'Revisar domingo guardado':'Registrar domingo'}</button>
 </section>`
}
function updateNet(){
 const area=$('#netval')
 try{
  const {net}=breakdown(draft.unit,draft.mask,cents(draft.gas));area.textContent=money(net);area.classList.toggle('loss',net<0)
 }catch{area.textContent='—'}
}
function planText(g,saved,short=false,useDidi=!!s.useDidiForecast){
 const f=forecast(s,today(),g.target-saved,g.rate,useDidi)
 if(!f.count&&f.count!==0)return 'Sin aporte semanal previsto'
 if(f.count===0)return '¡Meta alcanzada!'
 const unit=f.didiWeeks>0?(f.count===1?' semana':' semanas'):(f.count===1?' domingo':' domingos')
 const perLabel=f.didiWeeks>0?' por semana':' por domingo'
 return (short?'':money(f.weekly)+perLabel+' · ')+fmt.format(f.count)+unit+(f.day?' · '+nice(f.day,true):'')
}
function goalCard(g,t){
 const val=t.byGoal[g.id],pct=val===g.target?100:Math.floor(val/g.target*100)
 let paceHtml=''
 if(g.deadline&&val<g.target){
  const p=goalPace(g.target-val,g.deadline,today())
  paceHtml=p.expired?`<div class="goal-pace loss">Plazo vencido · ${nice(g.deadline,true)}</div>`:`<div class="goal-pace">Meta ${nice(g.deadline,true)} · <b>${money(p.perDay)}</b>/día · <b>${money(p.perWeek)}</b>/sem · <b>${money(p.perMonth)}</b>/mes</div>`
 }
 return `<button data-a="detail" data-id="${g.id}" class="goal"><div class="row"><div class="title">${stamp(icons[g.icon],'tone'+g.icon)}<h3>${esc(g.name)}</h3></div><b>${pct}%</b></div>
 <div class="progress"><span style="width:${100*val/g.target}%"></span></div>
 <div class="row sub"><span><strong>${money(val)}</strong> de ${money(g.target)}</span><span>Faltan ${money(g.target-val)}</span></div>
 <div class="rate">${i('cal',16)} ${planText(g,val,true)}</div>${paceHtml}</button>`
}
function goalsPanel(t,all=false){
 const has=s.goals.length>0
 return `<section class="card goals"><div class="row">${heading('goals','Mis metas')}${has?btn('new','Nueva','plus','link'):''}</div>
 ${has?`<div class="goal-list">${s.goals.slice(0,all?undefined:2).map(g=>goalCard(g,t)).join('')}</div>
 ${!all&&s.goals.length>2?btn('goals','Ver todas las metas','','soft full'):''}
 <p class="hint">${s.useDidiForecast&&didiWeeklyAverage(s,today()).weeks>0?'Las fechas combinan los pagos de los domingos con tu promedio semanal de DiDi.':'Las fechas se estiman con los pagos de los domingos. Los apartados de DiDi se suman al registrarlos.'}</p>`:
 `<div class="empty"><img src="./meta.png" width="210" height="131" alt="" decoding="async"><h3>¿Para qué quieres ahorrar?</h3>
 <p>Elige algo como una moto o fija una cantidad que quieras juntar.</p>
 ${btn('new','Crear mi primera meta','plus','soft')}</div>`}</section>`
}
function eventInfo(e){
 const linked=e.goal?esc(goal(e.goal).name):''
 let ic='plus',color='',name=esc(e.name),value=e.amount,desc=''
 if(e.type==='expense'){
  const cat=spendKinds[kindOf(e)]
  ic=cat.icon;color=cat.tone;value=-value
  desc=spendDesc(e)
  if(e.kind==='house'&&e.name!==cat.label)name='Para casa · '+name
 }
 if(e.type==='move'){ic='goals';name=(e.put>0?'Apartado para ':'Retiro de ')+linked;value=e.put;desc='Entre tu disponible y tus metas';color='blue'}
 if(e.type==='opening'){ic='pig';name='Ahorro inicial · '+linked;color='blue'}
 if(e.type==='released'){ic='wallet';name='Ahorro previo liberado';color='blue'}
 if(e.type==='seed'){ic='wallet';name=esc(e.name||'Saldo inicial');desc='Saldo inicial en disponible';color='blue'}
 if(['sunday','income','didi'].includes(e.type)){
  value-=e.cost
  if(e.type==='sunday'){ic='sun';color='gold';desc=money(e.amount)+' − '+money(e.cost)+' de gasolina'}
  else if(e.type==='didi'){ic='didi';color='tangerine';desc=(e.drive.scan&&!e.drive.trips?'Sin conteo':tripsText(e.drive.trips))+' · '+money(e.amount)+' − '+money(e.cost)}
  else if(e.cost)desc=money(e.amount)+' − '+money(e.cost)+' de gastos'
  if(e.put)desc+=(desc?' · ':'')+money(e.put)+' para '+linked
 }
 return {ic,color,name,value,desc}
}
let historyQuery='',historyFilter='all'
const historyFilters=[['all','Todo'],['didi','DiDi'],['sunday','Mi domingo'],['income','Ingresos'],['fuel','Gasolina'],['house','Para casa'],['extra','Otros gastos'],['goals','Metas']]
const normText=str=>String(str||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
function matchesHistory(e,filter,query){
 if(filter==='didi'&&!(e.type==='didi'||forDrive(e)))return false
 else if(filter==='sunday'&&!(e.type==='sunday'||(e.type==='expense'&&e.scope==='sunday')))return false
 else if(filter==='income'&&e.type!=='income'&&e.type!=='seed')return false
 else if(filter==='fuel'&&!(e.type==='expense'&&kindOf(e)==='fuel'))return false
 else if(filter==='house'&&!(e.type==='expense'&&e.kind==='house'))return false
 else if(filter==='extra'&&!(e.type==='expense'&&kindOf(e)==='extra'))return false
 else if(filter==='goals'&&!['move','opening','released'].includes(e.type)&&!e.put)return false
 if(query){
  const q=eventInfo(e),gName=e.goal?goal(e.goal)?.name||'':''
  const hay=normText([e.name,q.name,q.desc,nice(e.day,true),e.day,gName].join(' '))
  if(!hay.includes(normText(query)))return false
 }
 return true
}
function historyBody(sorted,all){
 const list=all?sorted.filter(e=>e.day.startsWith(historyMonth)&&matchesHistory(e,historyFilter,historyQuery)):sorted.slice(0,4)
 const t=totals({events:list,goals:s.goals}),breakdownCosts=spendStats(list)
 const filtered=all&&(historyFilter!=='all'||historyQuery.trim())
 const rowsHtml=list.map(e=>{const q=eventInfo(e);return `<button class="entry" data-a="event" data-id="${e.id}">${stamp(q.ic,q.color)}<span class="log"><b>${q.name}</b><small>${nice(e.day,true)}${q.desc?' · '+q.desc:''}</small></span><strong class="${q.value<0?'loss':q.color==='blue'?'':'green'}">${!privacyOn&&q.value>0?'+':''}${money(q.value)}</strong></button>`}).join('')
 return `${all?`<div class="metrics"><div>Ingresos<b>${money(t.income)}</b></div><div>Gastos<b>${money(t.spent)}</b></div><div>Neto<b>${money(t.income-t.spent)}</b></div></div><div class="cost-summary"><span>Gasolina <b>${money(breakdownCosts.fuel)}</b></span><span>Para casa <b>${money(breakdownCosts.house)}</b></span><span>Otros gastos <b>${money(breakdownCosts.extra)}</b></span>${breakdownCosts.deductions?'<span>Comisiones y retenciones <b>'+money(breakdownCosts.deductions)+'</b></span>':''}${btn('spendSummary','Ver gastos','chart','link','all')}</div><p class="hint">Los apartados, retiros y el saldo inicial no cuentan como ingresos ni gastos.</p>`:''}
 ${rowsHtml||`<p class="none">${filtered?'No hay movimientos que coincidan con tu búsqueda o filtro.':'Aquí verás tus ingresos, gastos y apartados cuando los registres.'}</p>`}`
}
function history(all=false){
 const sorted=[...s.events].reverse().sort((a,b)=>b.day.localeCompare(a.day))
 const group=[...new Set(sorted.map(e=>e.day.slice(0,7)))]
 if(!group.includes(historyMonth))historyMonth=''
 const tools=all&&sorted.length?`<div class="hist-tools"><div class="hist-search">${i('search',18)}<input type="search" id="histSearch" value="${esc(historyQuery)}" placeholder="Buscar movimiento, fecha o meta…" aria-label="Buscar en historial" autocomplete="off"><button type="button" id="clearSearch" data-a="clearSearch" aria-label="Limpiar búsqueda" ${historyQuery?'':'hidden'}>${i('close',16)}</button></div><div class="hist-chips" role="group" aria-label="Filtrar por tipo">${historyFilters.map(([k,v])=>`<button type="button" data-a="histFilter" data-id="${k}" aria-pressed="${historyFilter===k}">${v}</button>`).join('')}</div></div>`:''
 return `<section class="card history"><div class="row">${heading('history',all?'Historial':'Últimos movimientos','stone')}${all&&sorted.length?`<select id="period" aria-label="Mes"><option value="">Todo</option>${group.map(m=>`<option ${historyMonth===m?'selected':''} value="${m}">${date(m+'-01').toLocaleDateString('es-MX',{month:'short',year:'numeric'})}</option>`).join('')}</select>`:sorted.length?btn('history','Ver todo','','link'):''}</div>
 ${tools}
 <div id="histBody">${historyBody(sorted,all)}</div>
 </section>`
}
function render(){
 const t=totals(s)
 $('nav').innerHTML=[['home','Inicio'],['didi','DiDi'],['goals','Metas'],['history','Historial']].map(([k,v])=>`<button data-a="${k}" ${page===k?'aria-current="page"':''}>${i(k)}${v}</button>`).join('')
 if($('#syncBtn'))$('#syncBtn').innerHTML=i('sync',19)
 if($('#eyeBtn')){$('#eyeBtn').innerHTML=i(privacyOn?'eyeOff':'eye',20);$('#eyeBtn').setAttribute('aria-pressed',String(privacyOn));$('#eyeBtn').setAttribute('aria-label',privacyOn?'Mostrar montos':'Ocultar montos')}
 if($('#themeBtn')){$('#themeBtn').innerHTML=i(resolvedTheme()==='dark'?'sun':'moon',20);$('#themeBtn').setAttribute('aria-label',resolvedTheme()==='dark'?'Cambiar a tema claro':'Cambiar a tema oscuro')}
 $('#gear').innerHTML=i('settings',22)
 refreshCloudBox()
 const warn=locked?'<p class="loss">No pudimos leer tus datos. Revisa el almacenamiento del navegador antes de registrar movimientos.</p>':''
 if(page==='home'){
  main.innerHTML=warn+hero(t)+backupBanner()+driveHome()+spendHome()+`<div class="grid">${sundayPanel()}${goalsPanel(t)}</div>`+history();updateNet()
 }else if(page==='didi'){
  main.innerHTML=warn+drivePage()
 }else if(page==='goals'){
  main.innerHTML=warn+`<section class="hero compact"><div class="sky"></div><div class="balance"><span class="balance-title">${i('pig')} Total en metas</span><h1>${money(t.saved)} <small>MXN</small></h1><div class="actions">${btn('new','Crear meta','plus')}${btn('move','Apartar','pig','white')}</div></div></section>`+goalsPanel(t,true)
 } else main.innerHTML=warn+history(true)
}
function openSheet(title,html,label,fn){
 handler=fn
 form.innerHTML=`<div class="row top"><h2 id="modalTitle" tabindex="-1">${title}</h2><button type="button" class="round" data-a="close" aria-label="Cerrar">${i('close')}</button></div>
 <div class="body">${html}</div><div id="error" role="alert"></div>${label?`<button type="submit" class="primary full go">${label}</button>`:''}`
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0;$('#modalTitle').focus({preventScroll:true})
}
function error(e){
 if(!dialog.open)return toast(e.message)
 $('#error').textContent=e.message;$('#error').scrollIntoView({block:'nearest'})
}
form.onsubmit=e=>{e.preventDefault();try{handler?.()}catch(err){error(err)}}
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}}
function textField(value,placeholder,label='Concepto'){
 return `<label class="field">${label}<input id="concept" type="text" maxlength="40" value="${esc(value)}" placeholder="${placeholder}" autocomplete="off"></label>`
}
const eventDay=()=>`<label class="field">Fecha<input type="date" id="day" value="${today()}" max="${today()}" required></label>`
function goalSheet(old){
 const start=old?totals(s).byGoal[old.id]:0,didiAvg=didiWeeklyAverage(s,today())
 openSheet(old?'Editar meta':'Nueva meta',`${textField(old?.name||'','Ej. Moto o fondo de ahorro','Nombre de tu meta')}
 <div class="iconset" role="group" aria-label="Ícono">${icons.map((x,j)=>`<label title="${labels[j]}"><input type="radio" name="icon" value="${j}" ${j===(old?.icon||0)?'checked':''} aria-label="${labels[j]}"><span>${i(x,23)}</span></label>`).join('')}</div>
 ${field('target','¿Cuánto quieres juntar?',old?dec(old.target):'','10000')}
 ${old?pair('Ahorrado hasta hoy',money(start)):field('initial','¿Cuánto ya tienes ahorrado?','0')}
 <div class="field"><span>¿En cuánto tiempo quieres lograrlo? (opcional)</span>
 <div class="goal-when"><input type="text" inputmode="numeric" id="goalSpan" maxlength="4" placeholder="Ej. 6" autocomplete="off" aria-label="Cantidad de tiempo">
 <select id="goalUnit" aria-label="Unidad de tiempo"><option value="days">Días</option><option value="weeks">Semanas</option><option value="months" selected>Meses</option><option value="years">Años</option></select></div></div>
 <div class="goal-date-row"><label class="field"><span>O elige fecha límite</span><input type="date" id="goalDate" value="${old?.deadline||''}"></label><button type="button" class="link" id="clearDeadline" ${old?.deadline?'':'hidden'}>Quitar plazo</button></div>
 <div id="paceBox" class="box pace-box" hidden></div>
 <div class="box">${pair('Porcentaje a ahorrar','<span id="percent"></span>')}<input type="range" min="0" max="100" step="1" aria-label="Porcentaje de ahorro" id="rate" value="${old?.rate??50}">
 <label class="check-inline"><input type="checkbox" id="useDidi" ${s.useDidiForecast?'checked':''}> Incluir promedio semanal de DiDi (${didiAvg.weeks?money(didiAvg.weekly)+'/sem':'sin datos aún'})</label>
 <div id="projection"></div></div>
 <p class="hint">La estimación usa dos pagos de ${money(s.payment)} menos ${money(s.gas)} de gasolina y, si lo activas, tu promedio de DiDi. Tú confirmas cada apartado.</p>
 ${old?btn('removeGoal','Eliminar meta','delete','danger full',old.id):''}`,old?'Guardar cambios':'Crear meta',()=>{
  const name=$('#concept').value.trim()
  if(!name)throw Error('Dale un nombre a tu meta.')
  const target=amt('target',1),initial=old?start:amt('initial')
  if(initial>target)throw Error('Tu ahorro supera el objetivo. Ajusta la cantidad.')
  const deadline=($('#goalDate').value||'').trim()
  if(deadline){
   if(!/^\d{4}-\d\d-\d\d$/.test(deadline)||key(date(deadline))!==deadline)throw Error('Revisa la fecha límite de tu meta.')
   if(deadline!==old?.deadline&&deadline<=today())throw Error('Elige una fecha posterior a hoy para tu meta.')
   if(daysBetween(today(),deadline)>365*50)throw Error('Elige un plazo de hasta 50 años.')
  }
  const g={id:old?.id||uid(),name,target,rate:+$('#rate').value,icon:+form.elements.icon.value}
  if(deadline)g.deadline=deadline
  const n=clone(s)
  n.useDidiForecast=$('#useDidi').checked
  if(old)n.goals[n.goals.findIndex(v=>v.id===old.id)]=g
  else{
   n.goals.unshift(g)
   if(initial)n.events.push({id:uid(),type:'opening',day:today(),amount:initial,goal:g.id,put:initial,name:'Ahorro inicial'})
  }
  save(n,old?'Meta actualizada':'Meta creada')
 })
 function syncFromSpan(){
  const raw=($('#goalSpan').value||'').trim()
  if(!raw){preview();return}
  if(/^\d{1,4}$/.test(raw)&&+raw>0){
   const d=addSpan(today(),+raw,$('#goalUnit').value)
   if(daysBetween(today(),d)<=365*50)$('#goalDate').value=d
  }
  preview()
 }
 function preview(){
  const rate=+$('#rate').value,useDidi=$('#useDidi').checked
  $('#percent').textContent=rate+' %'
  const f=forecast(s,today(),1,rate,useDidi)
  const deadline=($('#goalDate').value||'').trim()
  const clr=$('#clearDeadline');if(clr)clr.hidden=!deadline
  const paceBox=$('#paceBox')
  let text='Indica un objetivo para estimar la fecha.'
  let rem=null
  try{
   const a=amt('target',1),b=old?start:amt('initial')
   if(b>a)text='El ahorro supera tu objetivo.'
   else{text=planText({target:a,rate},b,true,useDidi);rem=a-b}
  }catch{}
  if(paceBox){
   const validDate=/^\d{4}-\d\d-\d\d$/.test(deadline)&&key(date(deadline))===deadline
   if(!validDate||rem===null){paceBox.hidden=true;paceBox.innerHTML=''}
   else{
    const p=goalPace(rem,deadline,today())
    paceBox.hidden=false
    if(p.expired)paceBox.innerHTML='<p class="hint loss">Elige una fecha posterior a hoy para calcular el ritmo.</p>'
    else if(p.done)paceBox.innerHTML='<p class="hint">¡Ya alcanzaste el objetivo de esta meta!</p>'
    else{
     const cmp=f.weekly>=p.perWeek?'Con tu aporte previsto ('+money(f.weekly)+'/sem) sí alcanzas esta fecha.':f.weekly>0?'Tu aporte previsto es '+money(f.weekly)+'/sem; necesitarías ~'+money(p.perWeek-f.weekly)+' extra por semana.':'Aproximado según lo que falta por juntar hasta esa fecha.'
     paceBox.innerHTML=`<div class="row pace-head"><b>Ritmo aproximado</b><small>${nice(deadline,true)} · ${timeLeftText(p.days)}</small></div>
     <div class="pace-grid"><div><span>Al día</span><strong>${money(p.perDay)}</strong></div><div><span>A la semana</span><strong>${money(p.perWeek)}</strong></div><div><span>Al mes</span><strong>${money(p.perMonth)}</strong></div></div>
     <p class="hint">${cmp}</p>`
    }
   }
  }
  $('#projection').innerHTML=`<strong>${money(f.weekly)} ${f.didiWeeks>0?'por semana':'por domingo'}</strong><p>${text}</p>`
 }
 for(let el of form.querySelectorAll('input'))el.oninput=preview
 $('#goalSpan').oninput=syncFromSpan
 $('#goalUnit').onchange=syncFromSpan
 $('#goalDate').oninput=$('#goalDate').onchange=()=>{$('#goalSpan').value='';preview()}
 $('#clearDeadline').onclick=()=>{$('#goalSpan').value='';$('#goalDate').value='';preview()}
 $('#useDidi').onchange=preview
 preview()
}
function detail(g){
 const t=totals(s),v=t.byGoal[g.id],f=forecast(s,today(),g.target-v,g.rate)
 let paceCard=''
 if(g.deadline&&v<g.target){
  const p=goalPace(g.target-v,g.deadline,today())
  if(p.expired)paceCard=`<div class="box pace-box">${pair('Fecha objetivo',nice(g.deadline,true))}<p class="hint loss">El plazo venció. Edita la meta si quieres definir una nueva fecha.</p></div>`
  else{
   const cmp=f.weekly>=p.perWeek?'Con tu aporte previsto ('+money(f.weekly)+'/sem) sí alcanzas esta fecha.':f.weekly>0?'Tu aporte previsto es '+money(f.weekly)+'/sem; necesitarías ~'+money(p.perWeek-f.weekly)+' extra por semana.':''
   paceCard=`<div class="box pace-box"><div class="row pace-head"><b>Para lograrlo el ${nice(g.deadline,true)}</b><small>${timeLeftText(p.days)}</small></div>
   <div class="pace-grid"><div><span>Al día</span><strong>${money(p.perDay)}</strong></div><div><span>A la semana</span><strong>${money(p.perWeek)}</strong></div><div><span>Al mes</span><strong>${money(p.perMonth)}</strong></div></div>
   ${cmp?`<p class="hint">${cmp}</p>`:''}</div>`
  }
 }
 openSheet(esc(g.name),`<div class="box">${pair('Ahorrado',money(v))}${pair('Objetivo',money(g.target))}${pair('Te faltan',money(g.target-v),'sum')}</div>
 ${paceCard}
 <div>${pair(f.didiWeeks>0?'Del neto semanal':'Del neto del domingo',g.rate+' %')}<p class="hint">${planText(g,v)}. ${f.didiWeeks>0?'Incluye tu promedio semanal de DiDi ('+money(f.didiWeekly)+').':'Estimación con dos pagos y '+money(s.gas)+' de gasolina cada domingo para esta meta.'}</p></div>
 ${v<g.target?btn('move','Apartar dinero','plus','primary full',g.id):''}
 ${v>0?btn('out','Pasar a disponible','wallet','soft full',g.id):''}
 ${btn('edit','Editar meta','edit','plain full',g.id)}`)
}
function goalSelect(id='',opt=false){
 const t=totals(s)
 const options=s.goals.filter(g=>g.id===id||t.byGoal[g.id]<g.target)
 return `<label class="field">${opt?'¿Quieres apartar algo?':'Meta'}<select id="dest">${opt?'<option value="">Dejar todo disponible</option>':''}${options.map(g=>`<option value="${g.id}" ${id===g.id?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label>`
}
function transfer(id,out=false){
 const t=totals(s),g=goal(id)
 if(!s.goals.length)return goalSheet()
 if(!out&&!s.goals.some(v=>t.byGoal[v.id]<v.target))return toast('Todas tus metas están completas. Crea otra para seguir ahorrando.')
 openSheet(out?'Retirar de la meta':'Apartar dinero',`
 ${out?pair(esc(g.name),money(t.byGoal[id])):pair('Disponible para gastar',money(t.cash))}
 ${out?'':goalSelect(id)}
 ${field('value','Cantidad','')}
 <p class="hint">Este registro mueve dinero entre tu disponible y tus metas dentro de Domingo.</p>`,out?'Pasar a disponible':'Confirmar apartado',()=>{
  const amount=amt('value',1)
  if(!out&&amount>t.cash) throw Error('No tienes suficiente dinero disponible para ese apartado.')
  const n=clone(s)
  n.events.push({id:uid(),day:today(),name:out?'Retiro':'Apartado',type:'move',amount,put:out?-amount:amount,goal:out?id:$('#dest').value})
  save(n,out?'Dinero disponible':'Dinero apartado')
 })
}
function income(isSunday=false,old=null){
 const r=isSunday?sunRecord():old
 if(isSunday&&!draft.mask)throw Error('Selecciona al menos un pago recibido.')
 const cost=isSunday?cents(draft.gas):0
 const {gross,net,count}=breakdown(draft.unit,draft.mask,cost)
 const t=totals(s)
 const has=s.goals.some(g=>g.id===r?.goal||t.byGoal[g.id]<g.target)
 openSheet(isSunday?'Domingo '+nice(week,true):(r?'Editar ingreso':'Ingreso extra'),`
 ${isSunday?`<div class="box">${pair(count===1?'1 pago':'2 pagos',money(gross))}${pair('Gasolina','−'+money(cost))}${pair('Ingreso neto',money(net),'sum')}</div>`:
 textField(r&&r.name!=='Ingreso extra'?r.name:'','Ej. Venta')+field('value','Ingreso recibido',r?dec(r.amount):'')+field('cost','Gastos de ese ingreso',r?dec(r.cost):'0')+`<label class="field">Fecha<input type="date" id="day" value="${r?.day||today()}" max="${today()}" required></label>`+pair('Ingreso neto','<span id="net"></span>')}
 ${has?goalSelect(r?.goal,true)+`<div id="putArea" hidden>${field('put','Apartar para la meta',dec(r?.put||0))}</div>`:''}
 ${pair('Cambio en tu disponible','<span id="cashChange"></span>','sum')}
 <p class="hint">${isSunday?(r?'Este cambio reemplazará el registro de ese domingo.':'Confirma solo los pagos que ya recibiste y el gasto real de gasolina.'):'Puedes registrar cualquier ingreso que ya hayas recibido.'} Los apartados son registros personales y no mueven dinero de tu banco.</p>`,r?'Guardar cambios':'Confirmar ingreso',()=>{
  if(!isSunday){
   const d=$('#day').value
   if(!d||key(date(d))!==d||d>today())throw Error('Elige la fecha de hoy o una fecha anterior.')
  }
  const e={type:isSunday?'sunday':'income',id:r?.id||uid(),day:isSunday?week:$('#day').value,name:isSunday?'Cobro del domingo':$('#concept').value.trim()||'Ingreso extra',amount:isSunday?gross:amt('value',1),cost:isSunday?cost:amt('cost'),goal:null,put:0}
  if(isSunday)Object.assign(e,{unit:draft.unit,mask:draft.mask})
  if($('#dest')?.value){
   e.put=amt('put')
   if(e.put)e.goal=$('#dest').value
  }
  const n=clone(s)
  if(r)n.events[n.events.findIndex(v=>v.id===r.id)]=e
  else n.events.push(e)
  save(n,r?(isSunday?'Domingo actualizado':'Ingreso actualizado'):'Ingreso registrado')
 })
 function refresh(suggest=false){
  const dest=$('#dest')?.value,g=goal(dest)
  if($('#putArea'))$('#putArea').hidden=!g
  try{
   const value=isSunday?net:amt('value')-amt('cost')
   if(!isSunday)$('#net').textContent=money(value)
   if(g&&suggest){
    const limit=g.target-t.byGoal[g.id]+(r?.goal===g.id?r.put:0)
    $('#put').value=dec(Math.min(limit,Math.max(0,Math.round(value*g.rate/100))))
   }
   const v=value-(g?amt('put'):0)-(r?r.amount-r.cost-r.put:0)
   $('#cashChange').textContent=(!privacyOn&&v>0?'+':'')+money(v)
  }catch{if(!isSunday)$('#net').textContent='—';$('#cashChange').textContent='—'}
 }
 if(has){$('#dest').onchange=()=>refresh(true);$('#put').oninput=()=>refresh()}
 if(!isSunday){$('#value').oninput=$('#cost').oninput=()=>refresh(true)}
 refresh()
}
function seedSheet(old=null){
 const base=totals(s).cash-(old?.amount||0)
 openSheet(old?'Editar saldo inicial':'Saldo inicial en disponible',`
 ${field('value','Monto inicial',old?dec(old.amount):'','0.00')}
 <label class="field">Fecha<input type="date" id="day" value="${old?.day||today()}" max="${today()}" required></label>
 ${textField(old&&old.name!=='Saldo inicial'?old.name:'','Ej. Dinero que ya tenía en cartera','Nota opcional')}
 <div class="box">${pair('Disponible después','<span id="seedAfter"></span>','sum')}</div>
 <p class="hint">Se suma a tu disponible sin contar como ingreso del mes en el historial.</p>`,old?'Guardar cambios':'Guardar saldo inicial',()=>{
  const day=$('#day').value
  if(!day||key(date(day))!==day||day>today())throw Error('Elige la fecha de hoy o una fecha anterior.')
  const amount=amt('value',1),note=$('#concept').value.trim()
  const e={id:old?.id||uid(),type:'seed',day,name:note||'Saldo inicial',amount,goal:null,put:0}
  const n=clone(s)
  if(old)n.events[n.events.findIndex(v=>v.id===old.id)]=e
  else n.events.push(e)
  save(n,old?'Saldo inicial actualizado':'Saldo inicial registrado')
 })
 function refresh(){
  try{$('#seedAfter').textContent=money(base+amt('value'))}
  catch{$('#seedAfter').textContent='—'}
 }
 $('#value').oninput=refresh;refresh()
}
const spendKinds={
 fuel:{label:'Gasolina',icon:'gas',tone:'tangerine'},
 extra:{label:'Gasto extra',icon:'ticket',tone:'blue'},
 house:{label:'Para casa',icon:'home',tone:''}
}
const kindOf=e=>e.kind||'extra'
const forDrive=e=>e.type==='expense'&&e.scope==='didi'
function costOf(e){
 if(e.type==='expense')return e.amount
 if(['income','sunday','didi'].includes(e.type))return e.cost
 return 0
}
function spendStats(list){
 const data={fuel:0,extra:0,house:0,deductions:0,total:0}
 for(const e of list){
  const n=costOf(e)
  data.total+=n
  if(e.type==='expense')data[kindOf(e)]+=n
  else if(e.type==='sunday')data.fuel+=n
  else if(e.type==='didi'){
   data.fuel+=e.drive.fuel
   data.extra+=e.drive.toll+e.drive.other
   data.deductions+=e.drive.fee+e.drive.tax
  }else if(e.type==='income')data.extra+=n
 }
 return data
}
function fuelText(e){
 return e.ml?fmtL.format(e.ml/1000)+' L · '+money(Math.round(e.amount*1000/e.ml))+'/L':''
}
const fmtL=new Intl.NumberFormat('es-MX',{maximumFractionDigits:3})
function spendDesc(e){
 const kind=spendKinds[kindOf(e)]
 return [kind.label,e.scope==='didi'?'DiDi':e.scope==='sunday'?'Mi domingo':e.kind==='house'?'':'Personal',fuelText(e)].filter(Boolean).join(' · ')
}
function expenseRow(e,withDate=false){
 const info=eventInfo(e),name=e.type==='expense'?info.name:'Gastos de '+(e.type==='sunday'?'Mi domingo':info.name)
 const note=e.type==='expense'?spendDesc(e):e.type==='didi'?'Incluidos en la jornada':'Incluidos en el ingreso'
 return `<button type="button" class="entry" data-a="event" data-id="${e.id}">${stamp(info.ic,info.color)}<span class="log"><b>${name}</b><small>${withDate?nice(e.day,true)+' · ':''}${note}</small></span><strong class="loss">${money(-costOf(e))}</strong>${i('right',16)}</button>`
}
function household(day,except){
 const month=day.slice(0,7)
 const list=s.events.filter(e=>e.type==='expense'&&e.kind==='house'&&e.id!==except&&e.day.startsWith(month)).reverse().sort((a,b)=>b.day.localeCompare(a.day))
 const total=list.reduce((n,e)=>n+e.amount,0)
 return {list,total}
}
function houseLink(){
 const {total}=household(today())
 return `<button type="button" class="summary-house" data-a="houseLedger"><span>${i('home',18)}Para casa este mes</span><span><b>${money(total)}</b>${i('right',17)}</span></button>`
}
function houseLedger(anchor=today()){
 const p=drivePeriod('month',anchor),{list,total}=household(anchor)
 openSheet('Dinero para casa',`<div class="drive-date spend-date">
 <button type="button" aria-label="Mes anterior" id="prevHouse">${i('left',18)}</button><span>${p.label}</span>
 <button type="button" aria-label="Mes siguiente" id="nextHouse" ${p.end>=today()?'disabled':''}>${i('right',18)}</button></div>
 <div class="box">${pair(list.length===1?'1 aportación':list.length+' aportaciones',money(total),'sum')}</div>
 ${btn('expense','Registrar aportación','plus','primary full','house')}
 <div class="house-list">${list.map(e=>`<button type="button" class="entry" data-a="event" data-id="${e.id}">${stamp('home')}<span class="log"><b>${e.name==='Para casa'?'Aportación para casa':esc(e.name)}</b><small>${nice(e.day,true)}</small></span><strong>${money(e.amount)}</strong>${i('right',16)}</button>`).join('')||'<p class="hint">Todavía no has registrado aportaciones este mes.</p>'}</div>`)
 $('#prevHouse').onclick=()=>houseLedger(add(p.start,-1))
 $('#nextHouse').onclick=()=>houseLedger(add(p.end,1))
 const addBtn=form.querySelector?.('[data-id="house"]')
 if(addBtn)addBtn.onclick=ev=>{ev.stopPropagation();expense('house',null,p.end<today()?p.end:today())}
}
let offlineReady=false
function offlineStatus(){
 const el=$('#offlineState')
 if(!el)return
 el.dataset.ready=offlineReady?'yes':'no'
 el.textContent=offlineReady?'Lista para usar sin conexión.':'Abre la app con internet para descargar la versión sin conexión.'
}
let updateShown=false
function showUpdateBar(){
 const el=$('#updateBar')
 if(!el||updateShown)return
 updateShown=true
 el.innerHTML=`<span>Hay una nueva versión lista</span><button type="button" class="soft" data-a="reloadApp">Actualizar</button><button type="button" class="round" data-a="dismissUpdate" aria-label="Cerrar">${i('close',16)}</button>`
 el.hidden=false
}
function setupApp(){
 if(typeof navigator==='undefined')return
 if(navigator.standalone||window.matchMedia?.('(display-mode: standalone)').matches)document.documentElement.classList.add('standalone')
 navigator.storage?.persist?.().catch(()=>{})
 if(!('serviceWorker' in navigator)||!window.isSecureContext||location.protocol==='file:')return
 const hadController=!!navigator.serviceWorker.controller
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadController)showUpdateBar()})
 navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'})
  .then(reg=>{
   if(reg.waiting&&hadController)showUpdateBar()
   reg.addEventListener?.('updatefound',()=>{
    const sw=reg.installing
    sw?.addEventListener('statechange',()=>{if(sw.state==='installed'&&hadController)showUpdateBar()})
   })
   return navigator.serviceWorker.ready
  })
  .then(()=>{offlineReady=true;offlineStatus()})
  .catch(()=>{offlineReady=false;offlineStatus()})
}


function spendHome(){
 const t=spendStats(s.events.filter(e=>e.day===today()))
 return `<section class="spend-home card">
 <button class="spend-today" data-a="spendSummary"><span>Gastos de hoy</span><strong>${money(t.total)}</strong>${i('right',17)}</button>
 <div class="quick-spend">${Object.entries(spendKinds).map(([k,v])=>`<button type="button" data-a="expense" data-id="${k}" aria-label="Registrar ${v.label.toLowerCase()}">${stamp(v.icon,v.tone)}<span>${v.label}</span>${i('plus',16)}</button>`).join('')}</div>
 ${houseLink()}
 </section>`
}
function spendSummary(mode='day',anchor=today()){
 const p=drivePeriod(mode,anchor)
 const rows=s.events.filter(e=>costOf(e)>0&&e.day>=p.start&&e.day<=p.end).reverse().sort((a,b)=>b.day.localeCompare(a.day))
 const t=spendStats(rows)
 openSheet('Mis gastos',`
 <div class="seg spend-switch" role="group" aria-label="Periodo de gastos">${Object.entries(driveRanges).map(([k,v])=>`<button type="button" data-a="spendSummary" data-id="${k}" aria-pressed="${mode===k}">${v}</button>`).join('')}</div>
 ${mode==='all'?'':`<div class="drive-date spend-date"><button type="button" id="prevCost" aria-label="Periodo anterior">${i('left',18)}</button><span>${p.label}</span><button type="button" id="nextCost" aria-label="Periodo siguiente" ${p.end>=today()?'disabled':''}>${i('right',18)}</button></div>`}
 <div class="box">${pair('Gasolina',money(t.fuel))}${pair('Otros gastos',money(t.extra))}${pair('Para casa',money(t.house))}${t.deductions?pair('Comisiones y retenciones',money(t.deductions)):''}${pair('Total gastado',money(t.total),'sum')}</div>
 <div class="spend-feed">${rows.map(e=>expenseRow(e,mode!=='day')).join('')||'<p class="hint">Aún no hay gastos en este periodo.</p>'}</div>
 ${btn('expense','Registrar gasto','plus','soft full','extra')}`)
 if(mode!=='all'){
  $('#prevCost').onclick=()=>spendSummary(mode,add(p.start,-1))
  $('#nextCost').onclick=()=>spendSummary(mode,add(p.end,1))
 }
}
function separateCosts(day,scope,except){
 return spendStats(s.events.filter(e=>e.id!==except&&e.type==='expense'&&e.day===day&&e.scope===scope))
}
function expense(initial='extra',old,when){
 const kind=old?kindOf(old):initial||'extra'
 const active=drivePeriod(driveRange,driveAnchor||today())
 const day=old?.day||when||(page==='didi'&&active.end<today()?active.end:today())
 const scope=old?.scope||(page==='didi'?'didi':'personal')
 const previous=totals(s).cash+(old?.amount||0)
 openSheet(old?'Editar gasto':'Registrar gasto',`
 <div class="seg expense-seg" role="group" aria-label="Tipo de gasto">${Object.entries(spendKinds).map(([k,v])=>`<button type="button" data-kind="${k}" aria-pressed="${kind===k}">${i(v.icon,18)}${v.label}</button>`).join('')}</div>
 <div class="drive-two expense-fields">${field('value','Monto',old?dec(old.amount):'','0.00')}<label class="field">Fecha<input type="date" id="day" value="${day}" max="${today()}" required></label></div>
 <div id="where"><label class="field">Cargar el gasto a<select id="scope"><option value="personal">Gastos personales</option><option value="didi">DiDi</option><option value="sunday">Mi domingo</option></select></label></div>
 <div id="fuelData"><div class="drive-two">
 <label class="field">Litros opcionales<input type="text" inputmode="decimal" id="litres" placeholder="Ej. 12.5" value="${old?.ml?old.ml/1000:''}" maxlength="10" autocomplete="off"></label>
 <div class="litre-rate"><span>Precio por litro</span><b id="perLitre">—</b></div></div></div>
 <label class="field"><span id="noteLabel"></span><input type="text" autocomplete="off" maxlength="70" id="concept" value="${esc(old&&old.name!==spendKinds[kind].label?old.name:'')}"></label>
 <div id="houseMonth" hidden>${pair('Para casa en el mes','<span id="houseAfter"></span>')}</div>
 <p class="hint" id="costHint"></p>
 <div class="box cost-preview" aria-live="polite">${pair('Disponible después','<span id="after"></span>','sum')}<p id="over" hidden class="hint loss">Este gasto deja tu saldo en negativo.</p></div>`,old?'Guardar cambios':'Guardar gasto',()=>{
  const day=$('#day').value
  if(!day||key(date(day))!==day||day>today())throw Error('Usa una fecha de hoy o anterior.')
  const amount=amt('value',1),scope=selectedScope()
  const e={id:old?.id||uid(),type:'expense',kind:now,scope,day,amount,goal:null,put:0,name:$('#concept').value.trim()||spendKinds[now].label}
  if(now==='fuel'&&$('#litres').value.trim())e.ml=readMl()
  const n=clone(s)
  if(old)n.events[n.events.findIndex(v=>v.id===old.id)]=e
  else n.events.push(e)
  const prev=driveAnchor
  if(page==='didi'&&scope==='didi'&&(day<active.start||day>active.end))driveAnchor=day
  try{save(n,(old?'Gasto actualizado':spendKinds[now].label+' · '+money(amount))+(scope==='didi'?' · DiDi':now==='house'?'':' · '+(scope==='sunday'?'Mi domingo':'Personal')))}
  catch(err){driveAnchor=prev;throw err}
 })
 let now=kind
 $('#scope').value=scope
 function selectedScope(){return now==='house'?'personal':$('#scope').value}
 function readMl(){
  const str=$('#litres').value.trim().replace(',','.')
  if(!/^\d{1,6}(\.\d{1,3})?$/.test(str)||+str<=0)throw Error('Escribe los litros con hasta tres decimales o deja el campo vacío.')
  return Math.round(+str*1000)
 }
 function updatePreview(){
  $('#over').hidden=true;$('#perLitre').textContent='—'
  const home=now==='house'
  $('#houseMonth').hidden=!home
  if(home){
   const current=household($('#day').value||today(),old?.id).total
   let extra=0
   try{extra=amt('value',1)}catch{}
   $('#houseAfter').textContent=money(current+extra)
  }
  try{
   const amount=amt('value',1),after=previous-amount
   $('#after').textContent=money(after);$('#after').classList.toggle('loss',after<0);$('#over').hidden=after>=0
   if(now==='fuel'&&$('#litres').value.trim()){
    try{$('#perLitre').textContent=money(Math.round(amount*1000/readMl()))}catch{}
   }
  }catch{$('#after').textContent='—'}
 }
 function refresh(){
  const day=$('#day').value,sunday=date(day).getDay()===0&&now==='fuel'
  const option=$('#scope option[value=sunday]')
  option.hidden=!sunday;option.disabled=!sunday
  if(!sunday&&$('#scope').value==='sunday')$('#scope').value='personal'
  const scope=selectedScope()
  $('#modalTitle').textContent=now==='house'?(old?'Editar aportación':'Dinero para casa'):(old?'Editar gasto':'Registrar gasto')
  const submit=form.querySelector?.('button.go')
  if(submit)submit.textContent=old?'Guardar cambios':now==='house'?'Guardar aportación':'Guardar gasto'
  $('#where').hidden=now==='house';$('#fuelData').hidden=now!=='fuel'
  for(const b of form.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind===now))
  $('.expense-fields .field span').textContent=now==='house'?'¿Cuánto diste?':now==='fuel'?'Total pagado':'Monto del gasto'
  $('#noteLabel').textContent=now==='house'?'¿A quién le diste el dinero? (opcional)':now==='fuel'?'Gasolinera o nota (opcional)':'Concepto (opcional)'
  $('#concept').placeholder=now==='house'?'Ej. Mamá':now==='fuel'?'Ej. Carga de la mañana':'Ej. Estacionamiento'
  let msg=now==='house'?'Anota el dinero que entregas para los gastos del hogar. Solo se descuenta de tu disponible.':scope==='didi'?'Se descuenta de tu ganancia de DiDi y de tu disponible una sola vez. No lo repitas en la jornada.':scope==='sunday'?'Esta carga se descuenta ahora. Al registrar Mi domingo, anota solo la gasolina adicional.':'Se descuenta de tu disponible sin cambiar la ganancia de DiDi.'
  const embedded=s.events.filter(e=>e.day===day&&['sunday','didi'].includes(e.type)).reduce((n,e)=>n+(e.type==='sunday'?e.cost:e.drive.fuel),0)
  if(now==='fuel'&&embedded)msg+=` Ya hay ${money(embedded)} de gasolina en los ingresos de esta fecha. Registra solo otra carga.`
  $('#costHint').textContent=msg
  updatePreview()
 }
 for(const b of form.querySelectorAll('[data-kind]'))b.onclick=()=>{now=b.dataset.kind;refresh()}
 $('#scope').onchange=$('#day').onchange=refresh
 $('#value').oninput=$('#litres').oninput=updatePreview
 refresh()
}


function dayPicker(){
 const current=recent(today())
 const options=[...new Set([week,...Array.from({length:54},(_,j)=>add(current,-7*j)),...s.events.filter(e=>e.type==='sunday').map(e=>e.day)])].sort().reverse()
 openSheet('Elegir domingo',`<label class="field">Fecha del cobro<select id="picked">${options.map(k=>`<option value="${k}" ${k===week?'selected':''}>${nice(k,true)}${s.events.some(e=>e.type==='sunday'&&e.day===k)?' · Registrado':''}</option>`).join('')}</select></label><p class="hint">Elige un domingo pasado o el de hoy. Puedes modificar lo cobrado y la gasolina de un registro anterior.</p>`,'Ver domingo',()=>{
  week=$('#picked').value;reset();tab('home')
 })
}
function eventSheet(e){
 if(e.type==='didi')return driveDetail(e)
 if(e.type==='expense'){
  const q=eventInfo(e)
  return openSheet(q.name,`<div class="box">${pair('Fecha',nice(e.day,true))}
   ${pair('Tipo',spendKinds[kindOf(e)].label)}
   ${e.kind==='house'?'':pair('Se descuenta de',e.scope==='didi'?'DiDi':e.scope==='sunday'?'Mi domingo':'Gastos personales')}
   ${e.ml?pair('Carga',fmtL.format(e.ml/1000)+' L')+pair('Precio por litro',money(Math.round(e.amount*1000/e.ml))):''}
   ${pair('Total pagado',money(e.amount),'sum')}</div>
   ${btn('editCost','Editar gasto','edit','primary full',e.id)}
   ${btn('remove','Eliminar gasto','delete','danger full',e.id)}`)
 }
 const {name,value}=eventInfo(e)
 openSheet(name,`<div class="box">${pair('Fecha',nice(e.day,true))}
 ${['income','sunday'].includes(e.type)?pair('Importe bruto',money(e.amount))+pair(e.type==='sunday'?'Gasolina':'Gastos',money(e.cost))+pair('Importe neto',money(value),'sum'):pair('Importe',money(e.amount))}
 ${e.goal?pair(esc(goal(e.goal).name),money(e.put)):''}</div>
 ${e.type==='sunday'?btn('editSun','Editar domingo','edit','soft full',e.day):''}
 ${e.type==='income'?btn('editIncome','Editar ingreso','edit','primary full',e.id):''}
 ${e.type==='seed'?btn('editSeed','Editar saldo inicial','edit','primary full',e.id):''}
 ${btn('remove','Eliminar movimiento','delete','danger full',e.id)}`)
}
function settings(){
 const bm=loadBackupMeta()
 openSheet('Ajustes',`<details class="install-help"><summary>${i('download',19)} Instalar en iPhone ${i('down',17)}</summary>
 <ol><li>Abre la página publicada en Safari y toca <b>Compartir</b>.</li><li>Elige <b>Agregar a Inicio</b> y activa <b>Abrir como app web</b> si aparece.</li><li>Toca <b>Agregar</b> y abre Domingo desde su icono con internet la primera vez.</li></ol>
 <p class="hint">Si ya usabas Domingo, exporta el respaldo anterior e impórtalo desde el icono nuevo.</p></details>
 <p id="offlineState" class="hint" role="status"></p>
 <div class="field"><span>Tema</span><div class="seg theme-seg" role="group" aria-label="Tema de la interfaz">${[['auto','Automático'],['light','Claro'],['dark','Oscuro']].map(([k,v])=>`<button type="button" data-a="setTheme" data-id="${k}" aria-pressed="${themeMode===k}">${v}</button>`).join('')}</div></div>
 <p class="hint">Estos valores se usan en nuevos domingos y en las proyecciones. Los cobros guardados se conservan.</p>
 ${field('payment','Monto por pago · 2 pagos',dec(s.payment))}
 ${field('gasBase','Gasolina por domingo',dec(s.gas))}
 <label class="check-inline"><input type="checkbox" id="cfgUseDidi" ${s.useDidiForecast?'checked':''}> Incluir promedio semanal de DiDi en proyecciones de metas</label>
 <div class="row">${btn('driveGoals','Metas de DiDi','target','plain full')}${btn('seed','Saldo inicial','wallet','plain full')}</div>
 <div class="box cloud-box">
 <strong>Respaldo en la nube (Cloudflare)</strong>
 <p id="cloudStatus" class="cloud-state" role="status"></p>
 ${cloud.key?`
 <label class="check-inline"><input type="checkbox" id="cloudAuto" ${cloud.auto?'checked':''}> Respaldar automáticamente al guardar</label>
 ${btn('cloudSync','Sincronizar ahora','sync','primary full')}
 <div class="row">${btn('cloudPush','Subir ahora','','white')}${btn('cloudPull','Restaurar','','white')}</div>
 ${btn('cloudDisconnect','Desconectar este dispositivo','','link full')}`:`
 <label class="field">Clave personal de respaldo<input type="password" id="cloudKeyInput" autocomplete="current-password" placeholder="Escribe tu clave de Cloudflare"></label>
 ${btn('cloudConnect','Conectar con Cloudflare','shield','primary full')}
 <p class="hint">Sincroniza tus datos con tu espacio privado en Cloudflare Workers + KV. Tu clave no se incluye en los respaldos JSON.</p>`}
 </div>
 <div class="box"><strong>Respaldo manual (archivo)</strong><p class="hint">Exporta una copia local antes de cambiar de navegador o eliminar la app.</p>
 <p class="hint">${bm.at?'Último respaldo: '+nice(bm.at,true):'Aún no has exportado un respaldo.'}</p>
 <div class="row">${btn('export','Exportar','','white')}${btn('import','Importar','','white')}</div>
 <input type="file" id="file" accept=".json,application/json" hidden></div>`,'Guardar ajustes',()=>{
  const n=clone(s);n.payment=amt('payment',1);n.gas=amt('gasBase');n.useDidiForecast=$('#cfgUseDidi').checked;save(n,'Ajustes guardados')
 })
 offlineStatus();refreshCloudBox()
 if($('#cloudAuto'))$('#cloudAuto').onchange=()=>{
  cloud.auto=$('#cloudAuto').checked;saveCloudMeta()
  if(cloud.auto&&cloud.pending)cloudPush({silent:true})
 }
 $('#file').onchange=async e=>{
  const f=e.target.files[0]
  if(!f)return
  try{
   if(f.size>8000000)throw Error()
   const next=validate(JSON.parse(await f.text()),today())
   openSheet('Importar respaldo',`<p>Se reemplazarán tus registros actuales por ${next.goals.length} metas y ${next.events.length} movimientos del archivo.</p>`,'Reemplazar mis registros',()=>{save(next,'Respaldo importado');markBackedUp()})
  }catch{error(Error('Ese archivo no es un respaldo válido de Domingo.'))}
 }
}
function run(a,id){
 switch(a){
  case 'home':case 'goals':case 'history':case 'didi':return tab(a)
  case 'scan':return selectScans()
  case 'addDrive':return driveSheet()
  case 'editDrive':return driveSheet(s.events.find(e=>e.id===id))
  case 'driveGoals':return driveGoalsSheet()
  case 'driveRange':driveRange=id;driveAnchor=null;return render()
  case 'driveNext':return changeDrivePeriod(1)
  case 'drivePrev':return changeDrivePeriod(-1)
  case 'csvDrive':return driveExport()
  case 'settings':return settings()
  case 'privacy':
   privacyOn=!privacyOn
   try{localStorage.setItem(privacyKey,privacyOn?'1':'0')}catch{}
   render();toast(privacyOn?'Montos ocultos':'Montos visibles');return
  case 'theme':
   themeMode=resolvedTheme()==='dark'?'light':'dark'
   try{localStorage.setItem(themeKey,themeMode)}catch{}
   applyTheme();render();return
  case 'setTheme':
   if(!['auto','light','dark'].includes(id))return
   themeMode=id
   try{localStorage.setItem(themeKey,themeMode)}catch{}
   applyTheme();render()
   for(const b of form.querySelectorAll('[data-a="setTheme"]'))b.setAttribute('aria-pressed',String(b.dataset.id===themeMode))
   return
  case 'snoozeBackup':snoozeBackup();render();toast('Te lo recordaremos en una semana');return
  case 'cloudConnect':return cloudConnect()
  case 'cloudSync':return cloudSync()
  case 'cloudPush':return cloudPush({silent:false,force:false})
  case 'cloudForcePush':return cloudPush({silent:false,force:true})
  case 'cloudPull':return cloudPull()
  case 'cloudDisconnect':
   clearTimeout(syncTimer)
   cloud={key:'',rev:'',lastSync:'',auto:true,pending:false,lastError:''}
   saveCloudMeta();settings();toast('Dispositivo desconectado de la nube');return
  case 'reloadApp':location.reload();return
  case 'dismissUpdate':if($('#updateBar'))$('#updateBar').hidden=true;return
  case 'histFilter':historyFilter=id;return render()
  case 'clearSearch':historyQuery='';render();$('#histSearch')?.focus();return
  case 'close':return dialog.close()
  case 'date':return dayPicker()
  case 'new':return goalSheet()
  case 'edit':return goalSheet(goal(id))
  case 'detail':return detail(goal(id))
  case 'move':case 'out':return transfer(id,a==='out')
  case 'income':return income()
  case 'editIncome':return income(false,s.events.find(e=>e.id===id))
  case 'seed':return seedSheet()
  case 'editSeed':return seedSheet(s.events.find(e=>e.id===id))
  case 'houseLedger':return houseLedger()
  case 'expense':return expense(id)
  case 'editCost':return expense('',s.events.find(e=>e.id===id))
  case 'spendSummary':return spendSummary(id||'day')
  case 'sunday':return income(true)
  case 'payment':
   draft.mask^=Number(id)
   $('.sunday').outerHTML=sundayPanel();updateNet()
   return
  case 'event':return eventSheet(s.events.find(e=>e.id===id))
  case 'editSun':
   week=id;reset();tab('home');$('.sunday').scrollIntoView({block:'center'});return
  case 'remove':return openSheet('Eliminar movimiento','<p>Se actualizarán los saldos y cualquier apartado asociado. Esta acción no se puede deshacer.</p>','Confirmar eliminación',()=>{
   const next=clone(s);next.events=next.events.filter(e=>e.id!==id)
   save(next,'Movimiento eliminado')
  })
  case 'removeGoal':{
   const v=totals(s).byGoal[id]
   return openSheet('Eliminar meta',`<p>Se liberarán ${money(v)} a tu disponible. Se conservarán los cobros y se quitarán los traspasos de esta meta. Esta acción no se puede deshacer.</p>`,'Confirmar eliminación',()=>{
    const next=clone(s)
    next.goals=next.goals.filter(g=>g.id!==id)
    next.events=next.events.filter(e=>e.goal!==id||e.type!=='move').map(e=>{
     if(e.goal===id){
      if(e.type==='opening'){e.type='released';e.name='Ahorro previo liberado'}
      e.goal=null;e.put=0
     }
     return e
    })
    save(next,'Meta eliminada')
   })
  }
  case 'export':
   downloadFile(new Blob([JSON.stringify(s)],{type:'application/json'}),'Domingo-'+today()+'.json')
   markBackedUp();render();toast('Respaldo descargado')
   return
  case 'import':return $('#file').click()
 }
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('button[data-a]')
 if(!b)return
 try{run(b.dataset.a,b.dataset.id)}catch(e){error(e)}
})
document.addEventListener('input',e=>{
 if(e.target.id==='gas'){draft.gas=e.target.value;updateNet()}
 else if(e.target.id==='histSearch'){
  historyQuery=e.target.value
  const clr=$('#clearSearch');if(clr)clr.hidden=!historyQuery
  const sorted=[...s.events].reverse().sort((a,b)=>b.day.localeCompare(a.day))
  if($('#histBody'))$('#histBody').innerHTML=historyBody(sorted,true)
 }
})
document.addEventListener('change',e=>{if(e.target.id==='period'){historyMonth=e.target.value;render()}})
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change',()=>{if(themeMode==='auto'){applyTheme();render()}})
window.addEventListener('online',()=>{if(cloud.key&&cloud.pending)cloudPush({silent:true})})
window.addEventListener('storage',e=>{if(e.key===storage&&e.newValue!==last){if(!dialog.open)location.reload();else toast('Los datos cambiaron en otra pestaña. Recarga antes de guardar.')}})
let lastDay=today()
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&today()!==lastDay&&!dialog.open){lastDay=today();week=recent(lastDay);reset();render()}})
applyTheme();reset();render()
setupApp()
if(cloud.key&&cloud.pending&&typeof navigator!=='undefined'&&navigator.onLine!==false)cloudPush({silent:true})

})()