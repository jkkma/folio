import { checkPhotoQuality } from './photo-quality.js'
import { qualityMessage } from './quality-message.js'
import { canScan, cloudOcr, defaultScanMethod, scanDocument, scanMethodNotice, scanMethods, scanNotice, webgpuUnavailable } from './ocr-transport.js'
import { documentSteps } from './shell-state.js'
import { parseDocument } from './vehicle.js'
import { makeWord } from './word.js'
const $=id=>document.getElementById(id)
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const I=n=>'<svg class="ico" aria-hidden="true"><use href="#ic-'+n+'"/></svg>'
const blank=()=>({demo:false,company:'',num:'',city:'',date:'',place:'',start:'',end:'',people:[],chair:'',clerk:'',notice:false,quorum:false,kind:'',make:'',model:'',year:'',state:'',plate:'',vin:'',seller:'',price:'',currency:'PYG',pay:'',terms:'',reason:'',outcome:'',votes:'',mode:'',sign1:'',sign2:'',scope:'',source:'',checked:false})
const example=()=>({...blank(),demo:true,company:'Lapacho del Sur S.A.',num:'24',city:'Asunción',date:'2026-12-14',place:'Av. Mariscal López 1250',start:'09:00',end:'09:45',
 people:[{id:'p1',name:'Ana Duarte',role:'Presidenta',ci:''},{id:'p2',name:'Carlos Benítez',role:'Vicepresidente',ci:''},{id:'p3',name:'Laura Ríos',role:'Síndica titular',ci:''}],
 chair:'p1',clerk:'p2',notice:true,quorum:true,kind:'Camioneta',make:'Toyota',model:'Hilux',year:'2025',state:'0 km',seller:'Caranday Automotores S.A.',price:'235.000.000',pay:'Al contado',reason:'facilitar el traslado del personal y de los equipos de la empresa',outcome:'Por unanimidad',mode:'Individual',sign1:'p1',scope:'gestionar la compra y suscribir la documentación de transferencia del vehículo',source:'Estatuto social, artículo 15 (ejemplo ficticio)',checked:true})
let a=example(),step=0,zoom=100,dirty=false,warnId,noticeTimer,previousFocus,scrollYBefore=0,confirmAction=null
const panels=['Reunión','Asistentes','Vehículo','Decisión','Revisión']
const headings=['Datos de la reunión','Asistentes a la reunión','Vehículo y compra','Decisión del directorio','Revisión del acta']
const icons=['Landmark','Users','CarFront','FilePenLine','ClipboardCheck']
const months=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']
const opts={state:['0 km','Usado'],pay:['Al contado','A crédito','A convenir','Otra modalidad'],currency:[['PYG','G. · Guaraníes'],['USD','US$ · Dólares']],outcome:['Por unanimidad','Por mayoría','No se aprueba','Se posterga'],mode:['Individual','Conjunta','Sin designación en esta acta']}
const labels={company:'Razón social',num:'N.º de acta',city:'Ciudad',date:'Fecha de la reunión',place:'Dirección de la reunión',start:'Hora de inicio',end:'Hora de cierre',chair:'Preside la reunión',clerk:'Actúa en secretaría',kind:'Tipo de vehículo',make:'Marca',model:'Modelo',year:'Año',state:'Condición',plate:'Chapa',vin:'N.º de chasis',seller:'Vendedor o empresa',price:'Precio',currency:'Moneda',pay:'Forma de pago',terms:'Condiciones de pago',reason:'Motivo de la compra',outcome:'Resultado de la votación',votes:'Detalle de la votación',mode:'Régimen de firma',sign1:'Persona autorizada',sign2:'Segunda persona autorizada',scope:'Alcance de la autorización',source:'Documento o cláusula de respaldo',name:'Nombre y apellido',ci:'Cédula de identidad',role:'Cargo'}
const mx={num:12,city:80,company:140,place:175,make:48,kind:55,year:4,plate:22,vin:40,price:22,reason:500,terms:300,scope:420,source:220,votes:260,name:130,role:70,ci:28,seller:150,model:64}
const person=id=>a.people.find(p=>p.id===id)
const isSindic=p=>/^s[ií]ndic[oa]/i.test(p.role.trim())
const approved=()=>['Por unanimidad','Por mayoría'].includes(a.outcome)
const joint=()=>a.mode==='Conjunta'
const assigned=()=>approved()&&['Individual','Conjunta'].includes(a.mode)
const toDash=s=>s.trim().replace(/[.\s]+$/,'')
const filled=k=>Boolean(String(a[k]??'').trim())
const tidy=s=>s.trim().replace(/\s+/g,' ')
const displayPerson=p=>p?tidy(p.name)+' ('+tidy(p.role)+(p.ci.trim()?', C.I. N.º '+p.ci.trim():'')+')':''
const joinEs=arr=>arr.length<2?arr.join(''):arr.slice(0,-1).join(', ')+' y '+arr.at(-1)
const optionsOfPeople=()=>a.people.map(p=>[p.id,p.name])
const yrMax=new Date().getFullYear()+2
function priceValue(){
 const v=a.price.trim(),re=a.currency==='PYG'?/^(?:\d{1,3}(?:\.\d{3})+|\d+)$/ : /^(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/
 if(!re.test(v))return null
 const n=Number(v.replaceAll('.','').replace(',','.'))
 if(n<=0||n>9999999999999)return null
 return new Intl.NumberFormat('es-PY',{minimumFractionDigits:a.currency==='PYG'?0:2,maximumFractionDigits:a.currency==='PYG'?0:2,useGrouping:'always'}).format(n)
}
const completeTime=t=>/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(t)
function validDate(t){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(t))return false
 const n=new Date(t+'T12:00:00Z');return Number.isFinite(+n)&&n.toISOString().slice(0,10)===t&&+t.slice(0,4)>0
}
function validate(k){
 const v=typeof a[k]==='string'?a[k].trim():''
 if(k==='people'&&!a.people.length)return 'Agregá al menos una persona presente.'
 if(k==='issues'&&a.people.length&&!a.people.some(isSindic))return 'Verificá la asistencia del síndico. No figura entre los presentes.'
 if(k==='notice'&&!a.notice)return 'Revisá la citación del síndico.'
 if(k==='quorum'&&!a.quorum)return 'Confirmá el quórum según el estatuto.'
 if(k==='checked'&&!a.checked)return 'Cotejá las facultades de firma con los antecedentes.'
 if(['notice','checked','quorum','people','issues'].includes(k))return ''
 if(!v)return 'Completá «'+labels[k]+'».'
 if(k==='date'&&!validDate(v))return 'Indicá una fecha válida.'
 if(['start','end'].includes(k)&&!completeTime(v))return 'Indicá una hora válida.'
 if(k==='end'&&completeTime(a.start)&&a.end<=a.start)return 'El cierre debe ser posterior al inicio en el mismo día.'
 if(k==='price'&&!priceValue())return a.currency==='PYG'?'Ingresá un importe positivo en guaraníes, sin decimales.':'Usá un importe positivo con coma para los decimales.'
 if(k==='year'&&(!/^\d{4}$/.test(v)||+v<1886||+v>yrMax))return 'Ingresá un año entre 1886 y '+yrMax+'.'
 if(['chair','clerk','sign1','sign2'].includes(k)&&!person(v))return 'Elegí una persona de la lista.'
 if(k==='sign2'&&a.sign1===a.sign2)return 'Elegí a otra persona para la firma conjunta.'
 if(k==='clerk'&&a.chair===a.clerk)return 'Verificá si corresponde que la misma persona cumpla ambos roles.'
 if(k==='scope'&&((joint()&&/a (?:su )?sola firma|firma individual/i.test(v))||(!joint()&&/firma conjunta|conjuntamente/i.test(v))))return 'El alcance menciona otro régimen de firma. Revisá ambos datos.'
 return ''
}
function keys(n){
 return [['company','num','city','date','place','start','end'],['people','chair','clerk','notice','quorum','issues'],['kind','state','make','model','year','seller','price','pay',...(['A crédito','Otra modalidad'].includes(a.pay)?['terms']:[])],['reason','outcome',...(a.outcome==='Por mayoría'?['votes']:[]),...(approved()?['mode']:[]),...(assigned()?['sign1',...(joint()?['sign2']:[]),'scope','source','checked']:[]) ]][n]||[]
}
function problems(n){return keys(n).map(k=>({k,msg:validate(k)})).filter(q=>q.msg)}
function allIssues(){return [0,1,2,3].flatMap(n=>problems(n).map(q=>({...q,n})))}
function formatTemporal(k,v){return k==='date'?(v?v.split('-').reverse().join('/'):'dd/mm/aaaa'):(v||'hh:mm')}
function field(k,w=12,c={}){
 const val=c.val??a[k]??'',type=c.type||'text',op=c.opts||opts[k]
 const icon=op?'ChevronDown':type==='date'?'CalendarDays':type==='time'?'Clock3':''
 const attrs=' id="f-'+k+'" name="'+k+'" '+(c.optional?'':'required ')+'aria-invalid="false" autocomplete="off"'+(c.hint?' aria-describedby="hint-'+k+'"':'')+(c.list?' list="'+k+'-opts"':'')
 const optsHTML=op?op.map(it=>{let [id,l]=Array.isArray(it)?it:[it,it];return '<option value="'+h(id)+'" '+(val===id?'selected':'')+'>'+h(l)+'</option>'}).join(''):''
 const more=' placeholder="'+h(c.ph||'')+'" maxlength="'+(mx[k]||125)+'"'+(c.numeric?' inputmode="'+c.numeric+'"':'')
 const temporal=['date','time'].includes(type)
 const input=op?'<select'+attrs+'>'+(!['currency'].includes(k)?'<option value="">'+h(c.ph||'Seleccionar')+'</option>':'')+optsHTML+'</select>':type==='textarea'?'<textarea'+attrs+more+'>'+h(val)+'</textarea>':'<input type="'+type+'"'+attrs+more+(k==='year'?' pattern="[0-9]{4}"':'')+' value="'+h(val)+'">'
 return '<div class="field s'+w+' '+(c.cls||'')+'"><label for="f-'+k+'">'+h(c.label||labels[k])+(c.optional?'<span class="optional">Opcional</span>':'')+'</label>'+(c.hint?'<span class="help pre" id="hint-'+k+'">'+h(c.hint)+'</span>':'')+'<div class="control '+(icon?'icon':'')+'">'+input+(temporal?'<span class="temporal" aria-hidden="true">'+h(formatTemporal(k,val))+'</span>':'')+(icon?I(icon):'')+'</div><div id="err-'+k+'" class="err" hidden></div>'+(c.list?'<datalist id="'+k+'-opts">'+c.list.map(x=>'<option value="'+h(x)+'"></option>').join('')+'</datalist>':'')+'</div>'
}
function tick(k,s){return '<div class="tick"><input name="'+k+'" id="f-'+k+'" type="checkbox" '+(a[k]?'checked':'')+'><label for="f-'+k+'">'+s+'</label></div>'}
const grid=(...fields)=>'<div class="grid">'+fields.join('')+'</div>'
const sub=s=>'<h3 class="subhead">'+s+'</h3>'
function attendance(){
 const rows=a.people.map(p=>'<div class="person"><div class="avatar" aria-hidden="true">'+h(tidy(p.name).split(' ').map(t=>t[0]).filter(Boolean).slice(0,2).join('').toUpperCase())+'</div><div class="pname">'+h(p.name)+'<span>'+h(p.role)+(p.ci?' · C.I. '+h(p.ci):'')+'</span></div><button type="button" data-act="edit" class="ml" data-id="'+p.id+'" aria-label="Editar a '+h(p.name)+'">'+I('Pencil')+'</button><button type="button" data-act="remove" data-id="'+p.id+'" aria-label="Quitar a '+h(p.name)+'">'+I('Trash2')+'</button></div>').join('')
 return '<p class="brief">Agregá solo a quienes estuvieron presentes. Sus nombres aparecerán al pie del acta.</p><div>'+(rows||'<div class="note">Todavía no hay asistentes.</div>')+'</div><button class="textbtn add" type="button" data-act="person">'+I('UserRoundPlus')+'Agregar asistente</button>'+sub('Funciones en la reunión')+grid(...['chair','clerk'].map(k=>field(k,6,{opts:optionsOfPeople(),ph:'Elegir asistente',cls:'wide-sm'})))+tick('notice','Verifiqué la citación del síndico.')+tick('quorum','Confirmé el quórum según el estatuto vigente.')+(!a.people.some(isSindic)?'<div class="note warn notice">No figura un síndico entre los presentes. Comprobá la asistencia sin agregar a quien no participó.</div>':'')
}
function vehicle(){
 return grid(field('kind',7,{ph:'Ej. Camioneta',list:['Automóvil','Camioneta','Furgón','Camión','Motocicleta','Utilitario','Ómnibus']}),field('state',5),field('make',4,{ph:'Toyota'}),field('model',5,{ph:'Hilux'}),field('year',3,{numeric:'numeric',ph:'2025'}),field('plate',5,{optional:true,ph:'ABCD 123'}),field('vin',7,{optional:true,ph:'Si se conoce'}))+sub('Datos de la compra')+grid(field('seller',12,{ph:'Nombre o razón social'}),field('currency',5),field('price',7,{ph:a.currency==='PYG'?'Ej. 150.000.000':'Ej. 25.000,00',numeric:'decimal'}),field('pay'),...(['A crédito','Otra modalidad'].includes(a.pay)?[field('terms',12,{type:'textarea',ph:'Entrega, cuotas, vencimientos u otras condiciones acordadas'})]:[]))
}
function decision(){
 const yes=approved()
 return grid(field('reason',12,{type:'textarea',ph:'Ej. trasladar equipos a las sucursales',hint:'Completá la frase «La compra se propone para…».'}),field('outcome',12,{ph:'Pendiente de confirmación'}),...(a.outcome==='Por mayoría'?[field('votes',12,{type:'textarea',ph:'Votos a favor, en contra, abstenciones y constancias'})]:[]))+
 (yes?sub('Autorización para firmar')+grid(field('mode',12,{ph:'Pendiente de confirmación'}),...(assigned()?[field('sign1',joint()?6:12,{opts:optionsOfPeople(),ph:'Elegir asistente',cls:'wide-sm'}),...(joint()?[field('sign2',6,{opts:optionsOfPeople(),ph:'Elegir asistente',cls:'wide-sm'})]:[]),field('scope',12,{type:'textarea',ph:'Ej. suscribir la documentación de transferencia',hint:'Describí qué se autoriza a hacer.'}),field('source',12,{ph:'Ej. Estatuto vigente, art. 15',hint:'Referencia interna para revisar. No se imprime.'})]:[]))+(assigned()?tick('checked','Verifiqué las facultades y la forma de firma en el documento de respaldo.'):''):'<div class="note notice">'+(a.outcome?'El borrador indicará el resultado elegido sin otorgar facultades de compra.':'Hasta que se confirme la votación, el acta no afirmará que se aprobó la compra.')+'</div>')
}
function review(){
 const count=allIssues().length
 const details=[a.company+' · N.º '+a.num,a.people.length+' asistentes',a.make+' '+a.model+' · '+money(),a.outcome+(assigned()?' · Firma '+a.mode.toLowerCase():'')]
 return '<div class="note '+(count?'warn':'good')+'"><b>'+(count?(count===1?'1 punto pendiente':count+' puntos pendientes'):'Datos completos para revisión')+'</b>'+(count?'Podés corregirlos ahora o descargar un borrador con los pendientes identificados.':'Leé el texto completo y cotejalo con los antecedentes antes de usarlo.')+'</div>'+panels.slice(0,4).map((p,i)=>{let items=problems(i);return '<button type="button" class="reviewline '+(items.length?'issue':'')+'" data-act="jump" data-step="'+i+'">'+I(items.length?'CircleAlert':'CircleCheck')+'<span><b>'+p+'</b><small>'+h(items.length?items.map(q=>q.msg).join(' '):details[i])+'</small></span>'+I('ChevronRight')+'</button>'}).join('')+'<div class="help rest">Estas comprobaciones son orientativas. La revisión final corresponde a la escribana.</div>'
}
function render(){
 documentSteps.value=panels.map((label,i)=>({label,active:step===i,complete:i<step&&!problems(i).length}))
 const html=step===0?grid(field('company',8,{ph:'Ej. Lapacho del Sur S.A.'}),field('num',4,{ph:'Ej. 24'}),field('city',6,{ph:'Ej. Asunción',cls:'date-sm'}),field('date',6,{type:'date',cls:'date-sm'}),field('place',12,{ph:'Calle, número y referencia'}),field('start',6,{type:'time'}),field('end',6,{type:'time'})):step===1?attendance():step===2?vehicle():step===3?decision():review()
 $('fields').innerHTML='<div class="heading"><span>'+I(icons[step])+'</span><h2 id="stepname" tabindex="-1">'+headings[step]+'</h2>'+(step===2?'<div class="vehicle-actions ml"><button type="button" class="paste" data-act="paste">'+I('MessageSquareText')+'Pegar mensaje</button>'+(document.documentElement.dataset.ocr==='true'?'<button type="button" class="paste" data-act="ocr">'+I('FileText')+'Escanear documento</button>':'')+'</div>':'')+'</div>'+html
 $('back').innerHTML=step?I('ArrowLeft')+'Anterior':I('Save')+'Guardar borrador'
 $('next').innerHTML=step===4?I('Download')+'Descargar Word':(step===3?'Revisar acta':'Siguiente')+I('ArrowRight')
 $('example').hidden=!a.demo
 $('example').textContent='Ejemplo'
 draw();layout()
}
function go(n,move=true){
 step=n;render()
 if(move){$('stepname').focus({preventScroll:true});const r=$('steps').getBoundingClientRect();if(r.top<0||r.top>innerHeight*.38)window.scrollBy(0,r.top-14)}
 $('desk').scrollTop=0
 if(!window.matchMedia('(max-width:910px)').matches&&n>0&&n<4){
   const r=$('paper').querySelector('[data-row="'+[0,2,5,8][n]+'"]')
   if(r)$('desk').scrollTop=Math.max(0,r.getBoundingClientRect().top-$('desk').getBoundingClientRect().top-78)
 }
}
function layout(){
 const panel=document.querySelector('.editor')
 const mainH=Math.max(548,Math.min(Math.round(panel.getBoundingClientRect().height),window.innerHeight-30))
 $('preview').style.setProperty('--ph',mainH+'px')
 const dw=$('desk').clientWidth
 if(!dw)return
 const max=$('preview').classList.contains('expanded')?830:740
 const pad=dw<525?32:dw<610?65:88
 const w=Math.min(max,dw-pad)*zoom/100
 $('paper').style.setProperty('--pw',w+'px')
 $('paper').style.setProperty('--fs',Math.min(18,Math.max(14,(w*100/zoom)/35))*zoom/100+'px')
 $('zoom').textContent=zoom+'%'
 document.querySelector('[data-act=out]').disabled=zoom<=70
 document.querySelector('[data-act=in]').disabled=zoom>=170
}
const money=()=>priceValue()?(a.currency==='USD'?'US$ ':'G. ')+priceValue():''
function docModel(){
 const blocks=[]
 const t=(s,b=false,key='',missing=false)=>({s,b,key,missing})
 const val=(key,alternative,fmt=x=>x,bold=false)=>validate(key)?t('['+alternative+']',false,key,true):t(fmt(a[key].trim()),bold,key)
 const pend=s=>t('['+s+']',false,'',true)
 const rich=(type,...tokens)=>{
 const r=tokens.map(v=>typeof v==='string'?t(v):v)
 r.forEach((run,i)=>{if(i&&r[i-1].s.endsWith('.')&&run.s.startsWith('.'))run.s=run.s.slice(1)})
 blocks.push({type,r})
 }
 const p=(...tokens)=>rich('p',...tokens)
 const who=(key,label)=>val(key,label,()=>person(a[key])?.name||'',true)
 const date=val('date','fecha',v=>{const [y,m,d]=v.split('-');return 'el '+Number(d)+' de '+months[+m-1]+' de '+y})
 rich('title','ACTA DE DIRECTORIO N.º ',val('num','número'))
 p('En la ciudad de ',val('city','ciudad'),', República del Paraguay, ',date,', siendo las ',val('start','hora de inicio'),' horas, se reúne el directorio de ',val('company','razón social',x=>x,true),', en ',val('place','dirección de la reunión'),'.')
 p(a.people.length===1?'Asiste a la reunión ':'Asisten a la reunión ',a.people.length?t(joinEs(a.people.map(displayPerson)),false,'people'):pend('asistentes'),'. Preside la sesión ',who('chair','quien preside'),' y actúa en secretaría ',who('clerk','responsable de secretaría'),'.')
 p(a.quorum?'Constatado el quórum conforme al estatuto social, se declara abierta la sesión.':pend('Verificar el quórum y la apertura de la sesión.'))
 rich('head','ORDEN DEL DÍA.')
 p(t('Punto único. ',true),'Consideración de la compra de un vehículo para la sociedad.')
 const desc=[val('kind','tipo de vehículo'),', marca ',val('make','marca',x=>x,true),', modelo ',val('model','modelo',x=>x,true),', año ',val('year','año'),', ',val('state','condición',x=>x==='Usado'?'de segunda mano':'0 km')]
 if(filled('plate'))desc.push(', chapa ',t(a.plate.trim(),false,'plate'))
 if(filled('vin'))desc.push(', chasis N.º ',t(a.vin.trim(),false,'vin'))
 p(t('DESARROLLO. ',true),'Se plantea la necesidad de adquirir un vehículo para ',val('reason','motivo de la compra',toDash),'. Se considera la oferta de ',val('seller','vendedor'),' por el vehículo que se detalla a continuación.')
 p(...desc,'. El precio propuesto es de ',val('price','precio y moneda',()=>money(),true),', ',val('pay','forma de pago',v=>v==='Otra modalidad'?'según las condiciones indicadas':v.toLowerCase()),...(['A crédito','Otra modalidad'].includes(a.pay)?['. Se establecen las siguientes condiciones de pago. ',val('terms','detalle del pago',toDash)]:[]),'.')
 rich('head','RESOLUCIÓN.')
 if(!a.outcome)p(pend('Dejar constancia del resultado de la votación y, si corresponde, de la autorización para firmar.'))
 else if(!approved())p(a.outcome==='Se posterga'?'El directorio resuelve postergar la decisión sobre la compra propuesta.':'El directorio resuelve no aprobar la compra propuesta.')
 else{
 p('El directorio resuelve ',t(a.outcome.toLowerCase(),false,'outcome'),' ',t('aprobar la adquisición',true),' del vehículo individualizado, en las condiciones indicadas precedentemente.',...(a.outcome==='Por mayoría'?[' Se deja constancia del resultado de la votación. ',val('votes','detalle de los votos',toDash),'.']:[]))
 if(!a.mode)p(pend('Confirmar si se confieren facultades de firma y a quiénes.'))
 else if(a.mode==='Sin designación en esta acta')p('En esta sesión no se designan personas autorizadas para la firma.')
 else if(!a.checked||validate('source')||validate('sign1')||(joint()&&validate('sign2'))||validate('scope'))p(pend('Confirmar personas autorizadas, régimen de firma, alcance y respaldo antes de incorporar la autorización.'))
 else p('Se autoriza a ',who('sign1','persona autorizada'),...(joint()?[' y a ',who('sign2','segunda persona autorizada')]:[]),t(joint()?', con firma conjunta, ':', a sola firma, ',true,'mode'),'para ',val('scope','alcance de la autorización',toDash),'.')
 }
 p('No habiendo otros asuntos que tratar, se levanta la sesión a las ',val('end','hora de cierre'),' horas. Firman al pie las personas presentes.')
 const signatures=a.people.map(p=>[p.name,p.role,...(p.ci?['C.I. N.º '+p.ci]:[])])
 return {blocks,signatures,banner:'Borrador'+(a.demo?' · Ejemplo':''),issues:allIssues()}
}
function draw(){
 const s=docModel(),active=document.activeElement?.name
 const inline=(b,idx)=>'<span data-row="'+idx+'">'+b.r.map(r=>{const x=r.b||b.type!=='p'?'<b>'+h(r.s)+'</b>':h(r.s);return r.missing?'<span class="missing">'+x+'</span>':active&&[r.key,r.key==='price'?'currency':''].includes(active)?'<mark>'+x+'</mark>':x}).join('')+'</span>'
 const title=s.blocks[0],body=s.blocks.slice(1).map((b,i)=>inline(b,i+1)).join(' ')
 $('paper').innerHTML='<p class="folio-title">'+inline(title,0)+' --------</p><p><b>'+h(s.banner.toUpperCase())+(s.issues.length?' · PENDIENTE DE REVISIÓN':'')+'. </b>'+body+(s.signatures.length?' <b>Firmantes: '+h(s.signatures.map(p=>p.join(' · ')).join('; '))+'.</b>':'')+'</p>'

}
function updateError(el,show,txt){
 if(!el)return
 const k=el.name,err=$('err-'+k)
 if(!err)return
 let msg=txt??(validate(k)||'')
 if(!show&&el.getAttribute('aria-invalid')!=='true')return
 el.setCustomValidity(msg);el.setAttribute('aria-invalid',msg?'true':'false')
 err.textContent=msg;err.hidden=!msg
 let ids=[$('hint-'+k)?.id,msg?err.id:''].filter(Boolean).join(' ')
 if(ids)el.setAttribute('aria-describedby',ids);else el.removeAttribute('aria-describedby')
 if(show&&msg){clearTimeout(noticeTimer);$('speech').textContent='';noticeTimer=setTimeout(()=>$('speech').textContent=msg,400)}
}
function setData(field){
 const k=field.name,old=a[k],v=field.type==='checkbox'?field.checked:field.value
 if(['date','time'].includes(field.type))field.nextElementSibling.textContent=formatTemporal(k,v)
 if(!Object.hasOwn(a,k)||v===old)return false
 a[k]=v;dirty=true;field.dataset.edited='1'
 if(['source','scope','mode','sign1','sign2','company','date','chair','clerk','outcome','price','currency','seller','make','model','kind','plate','vin','state','year'].includes(k)){a.checked=false;if($('f-checked'))$('f-checked').checked=false}
 if(['company','date'].includes(k)){a.quorum=false;a.notice=false}
 if(k==='mode'){a.sign2='';if(!assigned()){a.sign1='';a.scope='';a.source=''}}
 if(k==='outcome'&&!approved()){a.mode=a.sign1=a.sign2=a.scope=a.source=''}
 if(k==='outcome'&&v!=='Por mayoría')a.votes=''
 if(k==='currency'){a.price='';say('Ingresá el importe en la nueva moneda. No se realizó una conversión.')}
 if(k==='pay')a.terms=''
 return true
}
$('form').addEventListener('input',e=>{
 const el=e.target
 if(el.tagName==='SELECT')return
 if(setData(el)){updateError(el,false);if(el.name==='start')updateError($('f-end'),false);draw()}
})
$('form').addEventListener('change',e=>{
 const el=e.target,k=el.name
 setData(el)
 if(['pay','currency','mode','outcome'].includes(k)){render();$('f-'+k).focus({preventScroll:true});return}
 if(['sign1','sign2'].includes(k))updateError($('f-sign2'),false)
 if(['chair','clerk'].includes(k))updateError($('f-clerk'),false)
 if(el.tagName==='SELECT')updateError(el,true)
 draw()
})
$('form').addEventListener('focusin',e=>{if(e.target.name)draw()})
// Defer messages that would move the target between pointerdown and click.
let holding=false,blurcheck=null
document.addEventListener('pointerdown',()=>{holding=true},true)
function afterPointer(){
 holding=false
 if(blurcheck){const ready=blurcheck;blurcheck=null;setTimeout(ready,0)}
}
document.addEventListener('pointerup',afterPointer,true)
document.addEventListener('pointercancel',afterPointer,true)
$('form').addEventListener('focusout',e=>{
 const el=e.target
 if(!el.name)return
 if(el.name==='price'&&priceValue()){el.value=a.price=priceValue()}
 if(el.dataset.edited&&el.type!=='checkbox'&&el.tagName!=='SELECT'&&(el.required||el.value.trim())){
 const run=()=>{if(el.isConnected&&el!==document.activeElement)updateError(el,true)}
 if(holding)blurcheck=run;else run()
 }
 requestAnimationFrame(()=>draw())
})
$('form').addEventListener('submit',e=>{e.preventDefault();if(step===4)prepareExport('doc');else go(step+1)})
function closeDialog(){if($('modal').open)$('modal').close();confirmAction=null}
function dialog(title,content,actions='',form=false){
 $('dialogcontent').innerHTML='<div class="line"><h2 id="dialogtitle">'+h(title)+'</h2><button type="button" data-act="close" class="x" aria-label="Cerrar">'+I('X')+'</button></div>'+(form?'<form id="attForm" action="#" method="post" novalidate autocomplete="off" aria-labelledby="dialogtitle">':'')+content+(actions?'<div class="dlgbtn">'+actions+'</div>':'')+(form?'</form>':'')
 if(!$('modal').open)$('modal').showModal()
 $('modal').scrollTop=0
}
const button=(name,act,cl='outline',icon='')=>'<button type="button" data-act="'+act+'" class="btn '+cl+'">'+(icon?I(icon):'')+h(name)+'</button>'
function ask(title,msg,accept,act,alt='Cancelar'){
 confirmAction=act;dialog(title,'<div class="msg">'+msg+'</div>',button(alt,'close')+button(accept,'accept','primary'))
}
function say(msg){clearTimeout(warnId);$('toast').textContent=msg;$('toast').hidden=false;warnId=setTimeout(()=>$('toast').hidden=true,3500)}
function resetChecks(){
 a.notice=false;a.quorum=false;a.checked=false
 for(const k of ['sign1','sign2','chair','clerk'])if(!person(a[k]))a[k]=''
}
function editPerson(id){
 if(!id&&a.people.length>=100){say('Este prototipo admite hasta 100 asistentes.');return}
 const p=person(id)||{name:'',ci:'',role:''}
 dialog(id?'Editar asistente':'Agregar asistente',grid(field('name',12,{val:p.name,ph:'Nombre completo'}),field('role',12,{val:p.role,ph:'Elegí o escribí el cargo',list:['Presidenta','Presidente','Vicepresidenta','Vicepresidente','Directora titular','Director titular','Síndica titular','Síndico titular','Secretaria','Secretario']}),field('ci',12,{val:p.ci,optional:true,ph:'Ej. 1.234.567'}))+'<p class="help rest">Por cada asistente se agregará un espacio para su firma.</p>',button('Cancelar','close')+'<button class="btn primary" type="submit">'+(id?'Guardar cambios':'Agregar asistente')+'</button>',true)
 $('f-name').focus()
 const f=$('attForm')
 f.addEventListener('input',e=>updateError(e.target,false,''))
 f.onsubmit=e=>{
 e.preventDefault()
 const item={id:id||'p'+Date.now(),name:tidy($('f-name').value),role:tidy($('f-role').value),ci:tidy($('f-ci').value)}
 const dupe=a.people.find(m=>m.id!==id&&((m.ci&&item.ci&&m.ci.replace(/\W/g,'')===item.ci.replace(/\W/g,''))||(!item.ci&&tidy(m.name).toLowerCase()===item.name.toLowerCase())))
 for(const k of ['name','role','ci']){
 let err=(!item[k]&&k!=='ci')?'Completá este campo.':(dupe&&k===(item.ci?'ci':'name'))?'Esta persona ya está en la lista.':''
 updateError($('f-'+k),true,err);if(err){$('f-'+k).focus();return}
 }
 if(id)Object.assign(p,item);else a.people.push(item)
 resetChecks();dirty=true;closeDialog();render()
 document.querySelector('[data-id="'+item.id+'"]')?.focus({preventScroll:true})
 }
}
function download(blob,name){
 const url=URL.createObjectURL(blob),anchor=document.createElement('a')
 anchor.download=name;anchor.href=url;document.body.append(anchor);anchor.click();anchor.remove()
 setTimeout(()=>URL.revokeObjectURL(url),60000)
}
const baseName=()=>'Acta-'+(a.num.trim().replace(/[^a-z0-9_-]/gi,'')||'sin-numero')+'-vehiculo'+(a.demo?'-ejemplo':'')
function save(){
 download(new Blob([JSON.stringify({format:'Folio-Vehiculo-1',data:a},null,2)],{type:'application/json'}),baseName()+'.json')
 dirty=false;say('Borrador descargado. Para seguir, usá Archivo → Abrir borrador.')
}
function readFile(raw){
 let x=JSON.parse(raw),n=blank()
 if(x?.format!=='Folio-Vehiculo-1'||typeof x.data!=='object'||!x.data)throw Error()
 for(let [k,v] of Object.entries(n)){
 const d=x.data[k];if(typeof d!==typeof v)throw Error()
 if(typeof v==='string'&&(d.length>(mx[k]||125)||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(d)))throw Error()
 if(opts[k]&&d!==''&&!opts[k].some(o=>(Array.isArray(o)?o[0]:o)===d))throw Error()
 n[k]=d
 }
 if(!Array.isArray(n.people)||n.people.length>100||!['PYG','USD'].includes(n.currency)||new Set(n.people.map(p=>p.id)).size!==n.people.length)throw Error()
 n.people=n.people.map(p=>{
 for(let k of ['id','name','role','ci'])if(typeof p[k]!=='string'||p[k].length>(mx[k]||50)||(k!=='ci'&&!p[k].trim()))throw Error()
 if(!/^p\d+$/.test(p.id))throw Error()
 return {id:p.id,name:p.name,ci:p.ci,role:p.role}
 })
 for(const k of ['chair','clerk','sign1','sign2'])if(n[k]&&!n.people.some(x=>x.id===n[k]))throw Error()
 if((n.date&&!validDate(n.date))||(n.start&&!completeTime(n.start))||(n.end&&!completeTime(n.end)))throw Error()
 return n
}
function resetTo(data){
 if(document.body.classList.contains('full'))expand()
 a=data;zoom=100;dirty=false;go(0);window.scrollTo(0,0);$('desk').scrollLeft=0
}
$('draftfile').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return
 try{
 if(file.size>1024*1024)throw Error()
 const n=readFile(await file.text()),act=()=>{resetTo(n);say('Borrador abierto.')}
 if(dirty)ask('¿Abrir este borrador?','Se reemplazarán los cambios sin guardar del acta actual.','Abrir borrador',act);else act()
 }catch{dialog('No se pudo abrir el archivo','<p>Elegí un borrador .json guardado desde Folio. Los documentos de Word se editan en Word.</p>',button('Entendido','close','primary'))}
}
async function copyText(m){
 const text=[m.banner.toUpperCase()+(m.issues.length?' · PENDIENTE DE REVISIÓN':''),...m.blocks.map(b=>b.r.map(r=>r.s).join('')),...m.signatures.map(s=>'________________________\n'+s.join('\n'))].join('\n\n')
 try{await navigator.clipboard.writeText(text);say('Texto del borrador copiado.')}
 catch{
 dialog('Copiar texto','<p class="brief">Seleccioná el texto y usá la opción Copiar de tu dispositivo.</p><textarea id="plain" readonly aria-label="Texto del acta" rows="9">'+h(text)+'</textarea>',button('Cerrar','close'))
 $('plain').select()
 }
}
function exportNow(type){
 try{
 const m=docModel()
 if(type==='doc'){download(makeWord(m),baseName()+'.docx');say('Se descargó un borrador editable de Word.')}
 if(type==='copy')copyText(m)
 if(type==='print')window.print()
 }catch{dialog('No se pudo generar el archivo','<p>El borrador sigue abierto. Podés guardar los datos o copiar el texto del acta.</p>',button('Cerrar','close'))}
}
function prepareExport(type){
 const qs=allIssues()
 if(!qs.length){exportNow(type);return}
 const word=type==='doc'?'Descargar':type==='copy'?'Copiar':'Imprimir'
 confirmAction=()=>exportNow(type)
 dialog('Revisá los pendientes','<div class="msg"><p>El acta aún requiere revisión. Los datos sin completar se indican entre corchetes en el texto cuando corresponde.</p><ul>'+qs.slice(0,4).map(q=>'<li>'+h(q.msg)+'</li>').join('')+'</ul>'+(qs.length>4?'<p>Hay otros '+(qs.length-4)+' puntos en Revisión.</p>':'')+'</div>',button('Ir a revisión','review')+button(word+' borrador','accept','primary'))
}
function expand(){
 const on=!document.body.classList.contains('full')
 if(on){previousFocus=document.activeElement;scrollYBefore=window.scrollY}
 document.body.classList.toggle('full',on);$('preview').classList.toggle('expanded',on)
 document.querySelectorAll('.editor,.mast,.top,.mobilebar,.footnote').forEach(n=>n.inert=on)
 const el=$('expand');el.innerHTML=I(on?'X':'Maximize2');el.title=on?'Cerrar vista previa':'Pantalla completa';el.setAttribute('aria-label',el.title)
 layout()
 if(on)el.focus({preventScroll:true});else{window.scrollTo(0,scrollYBefore);previousFocus?.focus({preventScroll:true})}
}
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!$('modal').open&&document.body.classList.contains('full'))expand()
})
document.addEventListener('click',e=>{
 const b=e.target.closest('button[data-act]'),cmd=b?.dataset.act
 if(!cmd)return
 const id=b.dataset.id
 switch(cmd){
 case 'new':case 'sample':{
 const take=cmd==='sample'
 const act=()=>resetTo(take?example():blank())
 if(dirty)ask(take?'¿Restaurar el ejemplo?':'¿Empezar una nueva acta?','Los cambios que no hayas guardado se perderán. Para conservarlos, cancelá y elegí Archivo → Guardar borrador.',take?'Restaurar':'Empezar en blanco',act);else act()
 break}
 case 'paste':messageIntake();break
 case 'ocr':documentIntake();break
 case 'open':$('draftfile').click();break
 case 'local':dialog('Cómo usar Folio','<div class="msg"><p><b>Probá con el ejemplo.</b> Los datos iniciales son ficticios. Cambiá cualquier campo y mirá la vista previa. El ejemplo mantiene su marca al exportar.</p><p><b>Para empezar en blanco</b>, elegí Nueva acta. Podés avanzar aunque falten datos y ver los pendientes en Revisión. Folio usa una plantilla local. '+(cloudOcr?scanNotice:'La edición opcional con escaneo procesa documentos en este equipo mediante IA local.')+'</p><p><b>Escanear documentos:</b> '+(cloudOcr?'la PC de la oficina debe estar encendida.':'iniciá la edición local con OCR siguiendo las instrucciones del proyecto.')+' En Vehículo, elegí Escanear documento y revisá cada sugerencia antes de aplicarla. Las imágenes y la transcripción no se guardan en el borrador.</p><p><b>Para seguir después</b>, guardá un borrador .json y abrilo desde Archivo. Al cerrar o recargar esta página se pierden los cambios sin guardar. Guardá el archivo en una carpeta privada, ya que no está cifrado.</p><p><b>Descargar Word</b> crea una copia editable. Los cambios que hagas en Word no vuelven a Folio. Todo documento requiere revisión profesional.</p></div>',button('Entendido','close','primary'));break
 case 'jump':go(+b.dataset.step);break
 case 'review':closeDialog();if(document.body.classList.contains('full'))expand();go(4);break
 case 'back':step?go(step-1):save();break
 case 'save':save();break
 case 'person':case 'edit':editPerson(id);break
 case 'remove':ask('¿Quitar a esta persona?',h(person(id).name)+' dejará de figurar entre los asistentes y en las firmas.','Quitar',()=>{a.people=a.people.filter(p=>p.id!==id);resetChecks();dirty=true;render()});break
 case 'accept':{const fn=confirmAction;closeDialog();fn?.();break}
 case 'close':closeDialog();break
 case 'expand':expand();break
 case 'in':case 'out':case 'fit':zoom=cmd==='fit'?100:Math.min(170,Math.max(70,zoom+(cmd==='in'?10:-10)));layout();break
 case 'copy':case 'print':case 'doc':prepareExport(cmd);break
 }
})
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true}})
window.addEventListener('resize',layout)
if('ResizeObserver'in window)new ResizeObserver(layout).observe(document.querySelector('.editor'))
render()
document.fonts.ready.then(layout)

function parseVehicle(text){
 const s=text.replace(/[\u0000-\u0009\u000b-\u001f]/g,' ').trim()
 const r={},cap=t=>t[0].toUpperCase()+t.slice(1)
 const kind=s.match(/\b(camioneta|automóvil|automovil|camión|camion|motocicleta|utilitario|furgón|furgon|auto|suv|sedán|minibús)\b/iu)
 if(kind)r.kind=cap(kind[1].toLowerCase()).replace(/^Suv$/,'SUV')
 const makes=['Toyota','Nissan','Kia','Chevrolet','Volkswagen','Hyundai','Suzuki','Honda','Renault','Ford','Mitsubishi','Isuzu','Jeep','Mazda','BYD','Fiat','Peugeot','Audi','BMW','Subaru','Chery','JAC','GWM','Mercedes-Benz']
 const brand=s.match(new RegExp('\\b('+makes.join('|')+')\\b','iu'))
 const explicit=(re,max)=>{const x=s.match(re)?.[1]?.trim();return x&&x.length<=max?x:''}
 const b=explicit(/\bmarca\s*[:=]\s*([^,;\n]+)/iu,48)
 if(brand||b)r.make=b||makes.find(v=>v.toLowerCase()===brand[1].toLowerCase())
 const model=explicit(/\bmodelo\s*[:=]\s*([^,;\n]+)/iu,64)
 if(model)r.model=model
 else if(brand){
 let after=s.slice(brand.index+brand[0].length).trimStart().replace(/^modelo\s+/i,'')
 const name=after.match(/^([A-Z0-9][\p{L}\d-]*(?:\s+(?:Cross|Sport|Pro|Plus|Cruiser|Ranger|Cabina|Doble|4x4|4x2))*)/iu)?.[1]
 if(name&&!/^(?:\d{4}|de|a|con|la|por|para|año|color|usad[ao]|nuev[oa]|que|en|0|del|delantera|y|al|es|modelo|marca|chapa|s|precio|guaran[ií]es)$/i.test(name))r.model=cap(name)
 }
 const years=[...new Set(s.match(/\b(?:19|20)\d\d\b/g)||[])].filter(y=>+y<=yrMax)
 if(years.length===1)r.year=years[0]
 if(/\b0\s*km\b|\bcero kil[oó]metros\b/i.test(s))r.state='0 km'
 else if(/\busad[oa]\b/i.test(s))r.state='Usado'
 const plate=explicit(/\b(?:chapa|matr[ií]cula)\s*[:=]?\s*([A-Z]{3,4}[ -]?\d{3,4})\b/i,20)
 if(plate)r.plate=plate.toUpperCase()
 const seller=explicit(/\b(?:vendedor[a]?|proveedor[a]?)\s*[:=]\s*([^,;\n]+)/iu,150)
 if(seller)r.seller=seller
 const moneyHits=[...s.matchAll(/(?:\b(GS?|USD|US\$)\.?|([₲$]))\s*(\d[\d.,]*)\s*(millones?\b|millón\b)?/giu)]
 if(moneyHits.length===1){
 const [,unit,sym,amount,m]=moneyHits[0],cur=/^g/i.test(unit||'')||sym==='₲'?'PYG':'USD',value=amount.replace(/[.,]+$/,'')
 if(sym!=='$'&&/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value)){
 const n=Number(value.replaceAll('.','').replace(',','.'))*(m?1000000:1)
 if(n>0&&n<=9999999999999&&(cur!=='PYG'||Number.isInteger(n))){r.price=new Intl.NumberFormat('es-PY',{maximumFractionDigits:cur==='PYG'?0:2,useGrouping:'always'}).format(n);r.currency=cur}
 }
 }
 const cash=/\b(?:al contado|en efectivo)\b/iu.test(s),credit=/\b(?:a cr[eé]dito|en cuotas|financiad[ao])\b/iu.test(s)
 if(cash!==credit)r.pay=cash?'Al contado':'A crédito'
 return r
}
function messageIntake(){
 dialog('Cargar desde un mensaje','<p class="helper">Pegá una descripción de la compra. Se buscan coincidencias en este equipo mediante reglas simples, sin IA. Revisá cada sugerencia.</p><label class="fieldname" for="pasted">Mensaje del cliente</label><textarea id="pasted" name="message" spellcheck="false" maxlength="3600" placeholder="Ej. Camioneta Toyota Hilux 2025, 0 km, G. 235.000.000 al contado."></textarea><button type="button" id="filldemo" class="filldemo">Probar con un mensaje de ejemplo</button><div class="suggest" id="suggest"></div>',button('Cancelar','close')+'<button class="btn primary" id="analyze" type="button">Detectar datos</button>')
 const msg=$('pasted'),area=$('suggest'),btn=$('analyze')
 let found=null
 const clear=()=>{found=null;area.innerHTML='';btn.textContent='Detectar datos'}
 msg.oninput=clear;area.addEventListener('change',()=>{if($('pickerror'))$('pickerror').textContent=''})
 $('filldemo').onclick=()=>{msg.value='Queremos comprar una camioneta Nissan Frontier 2024, usada, por Gs. 195.000.000 al contado.\nVendedor: Automotores del Lago S.A.';clear();msg.focus();msg.setSelectionRange(0,0);msg.scrollTop=0}
 msg.focus()
 btn.onclick=()=>{
 if(!found){
 const fields=parseVehicle(msg.value)
 if(!Object.keys(fields).length){area.innerHTML='<div class="note warn" role="status">No se reconocieron datos. Probá con la marca, el modelo y un precio como G. 150.000.000, o cargalos manualmente.</div>';return}
 found=fields
 const display=(data,k)=>k==='price'&&data.price?(data.currency==='USD'?'US$ ':'G. ')+data.price:data[k]
 const valid=Object.keys(fields).filter(k=>k!=='currency')
 const unrec=['kind','state','make','model','year','seller','price','pay'].filter(k=>!fields[k])
 area.innerHTML='<p><b>Marcá los datos que querés aplicar.</b> Los demás campos se conservarán.</p>'+valid.map(k=>'<div class="tick"><input type="checkbox" name="use" value="'+k+'" id="suggest-'+k+'"><label for="suggest-'+k+'"><strong>'+labels[k]+'</strong>'+h(display(fields,k))+(a[k]&&display(fields,k)!==display(a,k)?'<small>Reemplaza «'+h(display(a,k))+'»</small>':'')+'</label></div>').join('')+(unrec.length?'<p class="help rest">No se detectaron los siguientes datos. Verificá '+unrec.map(k=>labels[k].toLowerCase()).join(', ')+'.</p>':'')+'<div class="err" id="pickerror" role="status"></div>'
 btn.textContent='Aplicar selección'
 area.querySelector('input')?.focus()
 }else{
 const chosen=Array.from(area.querySelectorAll('input:checked'),el=>el.value)
 if(!chosen.length){$('pickerror').textContent='Seleccioná al menos un dato.';return}
 applyVehicleSelection(found,chosen)
 }
 }
}
$('modal').addEventListener('close',()=>{$('dialogcontent').replaceChildren();confirmAction=null})

function applyVehicleSelection(found,chosen){
 for(const k of chosen){if(k==='price')a.currency=found.currency;if(k==='pay'&&a.pay!==found[k])a.terms='';a[k]=found[k]}
 a.checked=false;dirty=true;closeDialog();go(2);say('Datos aplicados. Revisá la compra y volvé a confirmar las facultades de firma.')
}

function documentIntake(){
 const options=scanMethods.map(({id,label,enabled})=>`<option value="${id}"${enabled?'':' disabled'}>${h(label)}</option>`).join('')
 dialog('Escanear documento',`<p class="helper">Elegí una imagen JPG o PNG, o un PDF de hasta 5 páginas (máximo 16 MiB). Revisá el documento y seleccioná los datos que quieras usar.</p>
 <label class="fieldname" for="ocr-file">Documento del vehículo</label><input id="ocr-file" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg">
 <div class="ocr-method"><label class="fieldname" for="ocr-method">Método de reconocimiento</label><select id="ocr-method" aria-describedby="ocr-method-notice ocr-webgpu-notice">${options}</select>
 <p class="helper" id="ocr-method-notice" aria-live="polite"></p><p class="helper" id="ocr-webgpu-notice">${h(webgpuUnavailable)}</p></div>
 <div id="ocr-quality" role="status" aria-live="polite"></div><div id="ocr-status" role="status" aria-live="polite"></div><div id="ocr-result"></div>`,button('Cancelar','close')+'<button type="button" class="btn primary" id="ocr-run">Escanear</button>')
 const modal=$('modal'),file=$('ocr-file'),method=$('ocr-method'),status=$('ocr-status'),result=$('ocr-result'),run=$('ocr-run')
 let request=null,active=true,seq=0,pages=[],found=null,current=0,quality=Promise.resolve()
 modal.classList.add('ocr-dialog')
 const cleanup=()=>{active=false;seq++;request?.abort();pages=[];found=null;modal.classList.remove('ocr-dialog');modal.removeEventListener('close',cleanup)}
 modal.addEventListener('close',cleanup)
 function resetResult(){
  seq++;request?.abort();request=null;pages=[];found=null;result.replaceChildren();status.textContent=''
  run.disabled=!canScan(method.value);run.textContent='Escanear';method.disabled=false
  $('ocr-method-notice').textContent=scanMethodNotice(method.value)
 }
 method.value=defaultScanMethod()
 resetResult()
 method.onchange=resetResult
 file.onchange=()=>{resetResult();$('ocr-quality').textContent='';const selected=file.files[0];quality=selected?Promise.resolve().then(()=>checkPhotoQuality(selected)).then(codes=>{if(active&&file.files[0]===selected)$('ocr-quality').textContent=qualityMessage(codes)}).catch(()=>{}):Promise.resolve()}
 function showPage(source){
  if(source&&Number.isInteger(source.page)&&pages[source.page])current=source.page
  const p=pages[current], frame=$('ocr-frame');if(!p||!frame)return
  $('ocr-page-label').textContent='Página '+(current+1)+' de '+pages.length
  $('ocr-prev').disabled=current===0;$('ocr-next').disabled=current===pages.length-1
  frame.innerHTML='<img alt="Página '+(current+1)+' del documento" src="'+h(p.image)+'"><span id="ocr-highlight" hidden></span>'
  const box=source&&source.page===current&&p.blocks[source.block]?.bbox,mark=$('ocr-highlight')
  if(Array.isArray(box)&&box.length===4&&box.every(Number.isFinite)&&box[0]>=0&&box[1]>=0&&box[2]>box[0]&&box[3]>box[1]&&box[2]<=p.width&&box[3]<=p.height&&p.width>0&&p.height>0){
   const [x0,y0,x1,y1]=box;Object.assign(mark.style,{left:Math.max(0,x0/p.width*100)+'%',top:Math.max(0,y0/p.height*100)+'%',width:Math.max(0,Math.min(100,x1/p.width*100)-Math.max(0,x0/p.width*100))+'%',height:Math.max(0,Math.min(100,y1/p.height*100)-Math.max(0,y0/p.height*100))+'%'});mark.hidden=false
  }
  $('ocr-transcript').textContent=p.blocks.map(b=>b.text).join('\n')||'Sin texto reconocido en esta página.'
 }
 function review(){
  const keys=Object.keys(found.fields).filter(k=>k!=='currency'&&labels[k]);const display=(data,k)=>k==='price'&&data.price?(data.currency==='USD'?'US$ ':'G. ')+data.price:data[k]
  result.innerHTML='<div class="ocr-grid"><section class="ocr-view"><div class="ocr-nav"><button type="button" class="paste" id="ocr-prev">Anterior</button><span id="ocr-page-label"></span><button type="button" class="paste" id="ocr-next">Siguiente</button></div><div class="ocr-frame" id="ocr-frame"></div><details><summary>Ver transcripción</summary><pre id="ocr-transcript"></pre></details></section><section class="suggest ocr-suggest"><p><b>Revisá y marcá los datos que querés aplicar.</b> Usá «Ver en el documento» para ubicar cada dato disponible.</p>'+(found.conflicts.length?'<div class="note warn">Hay datos contradictorios ('+h(found.conflicts.map(k=>labels[k]||k).join(', '))+'). Cotejalos en el documento y completalos manualmente.</div>':'')+(keys.length?keys.map(k=>'<div class="tick"><input type="checkbox" id="ocr-'+h(k)+'" value="'+h(k)+'"><label for="ocr-'+h(k)+'"><strong>'+h(labels[k])+'</strong>'+h(display(found.fields,k))+'<small>Actual: '+h(a[k]?display(a,k):'sin completar')+'</small></label><button type="button" class="ocr-source paste" aria-label="Ver '+h(labels[k])+' en el documento" data-source="'+h(k)+'">Ver en el documento</button></div>').join(''):'<div class="note warn">No se detectaron datos para sugerir. Revisá la transcripción o completá los campos manualmente.</div>')+'<div class="err" id="ocr-pickerror" role="status"></div></section></div>'
  $('ocr-prev').onclick=()=>{current--;showPage()};$('ocr-next').onclick=()=>{current++;showPage()}
  result.querySelectorAll('.ocr-source').forEach(el=>{const source=found.sources[el.dataset.source],p=pages[source?.page],box=p?.blocks[source?.block]?.bbox;const valid=Array.isArray(box)&&box.length===4&&box.every(Number.isFinite)&&p.width>0&&p.height>0&&box[0]>=0&&box[1]>=0&&box[2]>box[0]&&box[3]>box[1]&&box[2]<=p.width&&box[3]<=p.height;if(!valid){el.disabled=true;el.textContent='Ubicación no disponible'}else el.onclick=()=>showPage(source)})
  result.querySelectorAll('.tick input').forEach(el=>el.addEventListener('change',()=>{$('ocr-pickerror').textContent=''}))
  showPage();run.textContent='Aplicar selección';run.disabled=!keys.length
 }
 run.onclick=async()=>{
  if(found){const chosen=Array.from(result.querySelectorAll('input:checked'),el=>el.value);if(!chosen.length){$('ocr-pickerror').textContent='Seleccioná al menos un dato.';return}applyVehicleSelection(found.fields,chosen);return}
  const f=file.files[0];if(!f){status.textContent='Elegí un documento para escanear.';return}
  if(f.size>16*1024*1024||!f.size){status.textContent='El archivo debe tener contenido y pesar como máximo 16 MiB.';return}
  if(!/\.(pdf|png|jpe?g)$/i.test(f.name)){status.textContent='Elegí un archivo PDF, PNG o JPG.';return}
  const selectedMethod=method.value
  const n=++seq;run.disabled=true;method.disabled=true;status.textContent='Comprobando la imagen en este equipo…';await Promise.race([quality,new Promise(resolve=>setTimeout(resolve,3000))]);if(!active||!modal.open||n!==seq)return;request=new AbortController();status.textContent=selectedMethod==='runpod'?'Procesando el documento. Esto puede tardar varios minutos.':'Procesando el documento en este equipo. Esto puede tardar varios minutos.';result.replaceChildren()
  try{
   const resultPages=await scanDocument(f,request.signal,selectedMethod,message=>{if(active&&modal.open&&n===seq)status.textContent=message})
   if(!active||!modal.open||n!==seq)return
   pages=resultPages;found=parseDocument(pages,parseVehicle);current=0;status.textContent='Lectura terminada. Comprobá los resultados con el documento.';run.disabled=false;review()
  }catch(e){if(!active||!modal.open||n!==seq||e.name==='AbortError')return;status.textContent=e.message||'No se pudo procesar el documento.';run.disabled=false;run.textContent='Reintentar'}
  finally{if(active&&modal.open&&n===seq){request=null;method.disabled=false}}
 }
}

export { allIssues, parseVehicle }
