const DomingoOCR=(()=>{'use strict'
// Los importes viajan en centavos y la duración en minutos.
const normal=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[−–—]/g,'-')
const sum=arr=>arr.reduce((v,n)=>v+n,0)
const pad=n=>String(n).padStart(2,'0')
function amounts(row){
 const str=normal(row).replace(/(\d)\s*([,.])\s*(?=\d)/g,'$1$2')
 const hits=str.match(/(?:[-+]\s*)?(?:[$s]\s*)?(?:[-+]\s*)?(?:\d{1,3}(?:[., ]\d{3})+|\d{1,9})[.,]\d{2}(?!\d)/g)||[]
 return hits.map(t=>Number(t.replace(/\D/g,''))*(t.includes('-')?-1:1))
}
function readDate(line,today){
 const months=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic']
 const s=normal(line).replace(/\bset/i,'sep')
 const found=s.match(/\b(\d{1,2})\s*(?:de\s+)?(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z.]*[,\s]*(?:de\s*)?((?:20)\d\d)?\b/)
 if(!found)return null
 const [,n,month,year]=found
 const stamp=y=>y+'-'+pad(months.indexOf(month)+1)+'-'+pad(Number(n))
 let day=stamp(year||today.slice(0,4))
 if(!year&&day>today)day=stamp(+today.slice(0,4)-1)
 const d=new Date(day+'T12:00:00')
 return d.getDate()===+n?{day,assumed:!year}:null
}
function geometry(tsv){
 let width=0
 const words=[]
 for(const line of tsv.split('\n')){
  const a=line.split('\t')
  if(a[0]==='1')width=Number(a[8])
  if(a[0]!=='5'||!a[11]?.trim())continue
  const [x,y,w,h]=a.slice(6,10).map(Number)
  words.push({txt:a[11].trim(),x,y,w,h,cx:x+w/2,cy:y+h/2,conf:+a[10]})
 }
 width=width||Math.max(1,...words.map(w=>w.x+w.w))
 const rows=[]
 for(const w of words.slice().sort((a,b)=>a.cy-b.cy)){
  const prev=rows[rows.length-1]
  if(prev&&Math.abs(prev.y-w.cy)<Math.max(width*.009,Math.min(prev.height,w.h)*.57)){
   prev.words.push(w);prev.height=Math.min(prev.height,w.h)
  }else rows.push({words:[w],y:w.cy,height:w.h})
 }
 for(const r of rows){
  r.words.sort((a,b)=>a.x-b.x)
  r.text=normal(r.words.map(w=>w.txt).join(' '))
  r.nums=amounts(r.text)
 }
 return {width,rows,words}
}
function readChart(source){
 const {words,width,rows}=source
 const axis=rows.find(r=>r.words.filter(w=>/^\d{1,2}:00$/.test(w.txt)).length>=2)
 if(!axis)return []
 const times=axis.words.filter(w=>/^([01]?\d|2[0-3]):00$/.test(w.txt))
 if(times.length<2||times.length>24)return []
 const dx=(times[times.length-1].cx-times[0].cx)/(times.length-1)
 if(dx<=0)return []
 const list=[]
 for(const time of times){
  const hour=parseInt(time.txt,10)
  if(list.some(x=>x.hour===hour))return []
  const candidates=words.filter(w=>w.cy<axis.y-width*.022&&w.cy>axis.y-width*.36&&Math.abs(w.cx-time.cx)<dx*.46&&amounts(w.txt).length===1&&!w.txt.includes('$'))
  if(!candidates.length)continue
  const best=candidates.sort((a,b)=>Math.abs(a.cx-time.cx)-Math.abs(b.cx-time.cx))[0]
  list.push({hour,value:amounts(best.txt)[0]})
 }
 return list
}
function describe(tsv,today){
 const frame=geometry(tsv),{rows,width}=frame
 const find=regex=>rows.findIndex(r=>regex.test(r.text))
 const last=r=>r?.nums[r.nums.length-1]
 const amountBy=regex=>last(rows[find(regex)])
 const idx=find(/ganancias?\s+totales?|total.*despues.*imp/)
 const balance=find(/efectivo|ganancias? en l[i1]nea/)
 const head=find(/tablero de ganancias|ingresos por km/)
 const detail=find(/desglose de ganancias/)
 const tx=amountBy(/^impuest[o0]s?\b/)
 const dateRows=rows.filter((r,i)=>i<(idx<0?5:idx)&&readDate(r.text,today))
 const day=dateRows.length?readDate(dateRows[0].text,today):null
 const header=idx>=0?rows.slice(idx,idx+2).map(r=>r.text).join(' '):''
 const period=dateRows.some(r=>/\d\s*[-–]\s*\d|\s[-–]\s| al \d|[a-z.]\s*-\s*\d/.test(r.text))
 const summary=idx>=0||balance>=0||detail>=0
 const info={summary,board:head>=0||tx!=null,day:day?.day,assumed:day?.assumed,period,before:/antes de imp/.test(header),chart:readChart(frame)}
 if(summary){
  const top=rows.slice(Math.max(idx+1,0),balance>=0?balance:detail>=0?detail:rows.length)
  const pair=top.find(r=>r.nums.length===2)
  const big=top.filter(r=>r.nums.length===1&&(!pair||r.y<pair.y)&&r.words.some(w=>Math.abs(w.cx-width*.5)<width*.21&&amounts(w.txt).length)).sort((a,b)=>b.height-a.height)[0]
  if(big&&!info.before)info.net=big.nums[0]
  if(pair){info.cash=pair.nums[0];info.online=pair.nums[1]}
  info.fare=amountBy(/ganancias? de viajes|viajes.*antes de imp/)
 }
 for(const [k,re] of Object.entries({bonus:/^recompensa/,tip:/^agradecimiento|^propina/,refund:/^reembolso/,other:/^otr[oa]\b/})){
  const n=amountBy(re)
  if(n!=null)info[k]=n
 }
 if(tx!=null)info.tax=Math.abs(tx)
 if(head>=0||find(/duraci.n|request\(s\)/)>=0){
  const scan=rows.slice(Math.max(0,head))
  const prices=scan.find(r=>r.nums.length===3)
  if(prices)[info.perKm,info.perTrip,info.perHour]=prices.nums
  const stat=scan.find(r=>/\d\s*h\s*(?:\d+\s*m|$)|\d+\s*min/.test(r.text))
  if(stat){
   const groups=[0,1,2].map(col=>stat.words.filter(w=>Math.min(2,Math.floor((w.x+Math.min(w.w*.5,width*.045))*3/width))===col).map(w=>w.txt).join(' ').toLowerCase())
   const mins=str=>{
    const m=str.match(/(?:(\d{1,2})\s*h\s*)?(\d{1,2})\s*m(?:i[nm])?\b|(\d{1,2})\s*h\b/i)
    if(!m||Number(m[2]||0)>=60)return
    const time=60*Number(m[1]||m[3]||0)+Number(m[2]||0)
    if(time<=1440)return time
   }
   if(/^\d{1,4}$/.test(groups[0]))info.trips=Number(groups[0])
   info.minutes=mins(groups[1]);info.active=mins(groups[2])
  }
 }
 return info
}
function combine(pages){
 const relevant=pages.filter(p=>p.summary||p.board)
 if(relevant.length!==pages.length||!pages.length)throw Error('No pude leer esta captura. Usa la vista Diario de «Tus ganancias», completa y sin recortes.')
 if(pages.some(p=>p.period||p.before))throw Error('Elige el resumen diario con las ganancias después de impuestos.')
 const main=pages.filter(p=>p.summary&&p.net!=null)
 if(!main.length)throw Error('Falta el total del día. Selecciona la captura superior con el total después de impuestos. Puedes incluir también la del tablero.')
 if(main.length>1||new Set(pages.map(p=>p.day).filter(Boolean)).size>1)throw Error('Selecciona un solo resumen diario y, si quieres, su tablero del mismo día.')
 const top=main[0],rest=pages.find(p=>p!==top)
 if(rest&&!rest.board)throw Error('Selecciona el resumen una sola vez. Para completar la jornada, agrega el tablero con los impuestos y la duración.')
 const get=k=>top[k]??rest?.[k]
 const net=top.net
 if(!Number.isSafeInteger(net)||net<0||net>=1e11)throw Error('Revisa el total de DiDi. Registra manualmente los ajustes negativos.')
 const report={net,images:pages.length,assumed:!!top.assumed,chart:[],inferred:false,netOnly:false}
 for(const k of ['cash','online','perTrip','perHour','perKm','active','minutes','trips','refund','other']){
  if(get(k)!=null)report[k]=get(k)
 }
 let tip=get('tip')||0,bonus=get('bonus')||0,fare=get('fare'),tax=get('tax')
 const add=(get('refund')||0)+(get('other')||0)
 const warnings=[]
 if(top.cash!=null&&top.online!=null&&top.cash+top.online!==net)warnings.push('El efectivo y el saldo en línea no coinciden con el total. Revisa el comprobante.')
 if(rest&&(!rest.day||!top.day))warnings.push('Confirma que las dos capturas son del mismo día.')
 if(top.assumed)warnings.push('DiDi no muestra el año. Revisa la fecha.')
 if(!top.day)warnings.push('Falta elegir la fecha de la jornada.')
 if(report.trips&&report.perTrip!=null&&Math.abs(report.trips*report.perTrip-net)>Math.ceil(report.trips/2)+1)warnings.push('Las solicitudes y el promedio no coinciden con el total. Verifica que el tablero sea del mismo día.')
 if(tax==null&&fare!=null&&fare+tip+bonus+add>=net){
  tax=fare+tip+bonus+add-net;report.inferred=true
  if(tax)warnings.push('La retención se calculó por diferencia. Confirma el importe o incluye el desglose de impuestos.')
 }
 if(fare==null&&tax!=null)fare=net+tax-tip-bonus-add
 if(fare==null||fare<0||tax==null||tip<0||bonus<0||fare+add<0){
  report.netOnly=true
  fare=net;tip=0;bonus=0;tax=0
  warnings.push('Se usará solo el neto. No vuelvas a descontar los impuestos.')
 }else{
  if(add)warnings.push('Se incluyeron los reembolsos y otros ajustes en el cobro por viajes.')
  fare+=add
 }
 const chart=top.chart||[]
 if(chart.length&&sum(chart.map(c=>c.value))===net)report.chart=chart
 if(!report.trips)warnings.push('Falta el número de viajes. Puedes completarlo desde el tablero.')
 if(!report.minutes)warnings.push('Sin duración detectada. Puedes anotar las horas en el formulario.')
 return {day:top.day||'',warnings,report,values:{fare,tax,tip,bonus,trips:report.trips||'',hours:report.minutes?Math.round(report.minutes*100/60):0}}
}
function blend(one,other){
 const result={...one}
 for(const k of Object.keys(other)){
  if(result[k]==null)result[k]=other[k]
 }
 for(const k of ['summary','board','before','period'])result[k]=one[k]||other[k]
 const fits=chart=>chart.length>0&&sum(chart.map(c=>c.value))===result.net
 if(fits(other.chart)&&(!fits(one.chart)||other.chart.length>one.chart.length))result.chart=other.chart
 else if(!fits(one.chart)&&other.chart.length>one.chart.length)result.chart=other.chart
 return result
}
return {describe,combine,blend}

})();
if(typeof module==='object'&&module.exports)module.exports=DomingoOCR;
