const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),url=require('url').pathToFileURL(path.resolve(__dirname, '../Folio.html')).href
const results = path.resolve(__dirname, '../test-results')
fs.mkdirSync(results, { recursive: true })
process.chdir(results)
;(async()=>{
const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,args:['--disable-dev-shm-usage']})
const failures=[]
try{
 const c=await b.newContext({viewport:{width:1365,height:820},locale:'es-PY',offline:true,acceptDownloads:true})
 const p=await c.newPage();p.setDefaultTimeout(6000)
 p.on('pageerror',e=>failures.push(e.message))
 p.on('console',m=>{if(m.type()==='error')failures.push(m.text())})
 p.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('blob:'))failures.push('request: '+r.url())})
 const l=s=>p.locator(s),click=s=>l(s).click(),act=s=>click('[data-act="'+s+'"]:visible'),fill=(k,v)=>l('#f-'+k).fill(v),sel=(k,v)=>l('#f-'+k).selectOption({label:v}),tick=k=>l('#f-'+k).check(),step=n=>l('#steps button').nth(n).click(),paper=()=>l('#paper').innerText()
 async function save(file,s){const dl=p.waitForEvent('download');await click(s);const event=await dl;await event.saveAs(file);return event.suggestedFilename()}
 async function person(name,role,id=''){await act('person');await fill('name',name);await fill('role',role);await fill('ci',id);await click('#attForm button[type=submit]')}
 await p.goto(url);await p.evaluate(()=>document.fonts.ready)
 assert.equal(await p.evaluate(()=>allIssues().length),0)
 await save('test.docx','.download');await p.pdf({path:'test-print.pdf',preferCSSPageSize:true})
 await act('expand');await act('in');assert.equal(await l('#zoom').innerText(),'110%');await act('fit');await p.keyboard.press('Escape')
 await step(2);await act('paste');await click('#filldemo');await click('#analyze')
 console.log('Message suggestions',await l('#suggest').innerText())
 await p.screenshot({path:'paste.png'})
 assert(await l('#suggest-price').isVisible());assert.equal(await l('#f-model').inputValue(),'Hilux')
 await click('#analyze');assert(await l('#pickerror').innerText())
 for(let k of ['make','model','year','price','seller','state'])await l('#suggest-'+k).check()
 await click('#analyze');assert.match(await paper(),/Frontier/);assert.match(await paper(),/195.000.000/);assert.doesNotMatch(await paper(),/a sola firma/)
 await sel('currency','US$ · Dólares');assert.equal(await l('#f-price').inputValue(),'')
 await fill('price','12500,45');await p.keyboard.press('Tab');assert.match(await paper(),/12.500,45/)
 await step(3);await sel('mode','Conjunta');await sel('sign2','Ana Duarte');await tick('checked');assert.doesNotMatch(await paper(),/con firma conjunta/);await sel('sign2','Carlos Benítez')
 await fill('scope','firmar a sola firma');await tick('checked');assert.doesNotMatch(await paper(),/con firma conjunta/)
 await fill('scope','suscribir la transferencia');await tick('checked');assert.match(await paper(),/con firma conjunta/)
 await sel('outcome','No se aprueba');assert.doesNotMatch(await paper(),/Se autoriza/);assert.match(await paper(),/no aprobar/)
 await step(1);await l('button[data-act=edit]').first().click();await fill('name','Nombre prueba');await click('#attForm button[type=submit]');assert.match(await paper(),/Nombre prueba/)
 await l('button[data-act=remove]').first().click();await act('accept');assert.doesNotMatch(await paper(),/Nombre prueba/)
 await step(0);await fill('end','08:00');await l('#f-end').blur();assert.equal(await l('#f-end').getAttribute('aria-invalid'),'true')
 await fill('end','09:30');assert.equal(await l('#f-end').getAttribute('aria-invalid'),'false')
 await act('new');await click('#modal .x');assert.equal(await l('#f-company').inputValue(),'Lapacho del Sur S.A.')
 await act('new');await act('accept');assert.equal(await l('#f-company').inputValue(),'');assert.doesNotMatch(await paper(),/Lapacho|Carlos|quórum conforme|se autoriza|por unanimidad/i)
 await click('.download');await save('unfinished.docx','#modal [data-act=accept]')
 await fill('company','Luz & Río S.A.');await fill('num','008');await fill('date','2026-12-01');await fill('city','San Lorenzo');await fill('place','Calle del Ensayo 001');await fill('start','13:05');await fill('end','14:30');await click('#next')
 await person('Marta Prueba','Presidenta','000.000');await person('Ramón Ejemplo','Vicepresidente','000.001');await person('Sofía Ficticia','Síndica titular')
 await sel('chair','Marta Prueba');await sel('clerk','Ramón Ejemplo');await tick('notice');await tick('quorum');await click('#next')
 await fill('kind','Automóvil');await sel('state','Usado');await fill('make','Kia');await fill('model','Rio');await fill('year','2020');await fill('plate','ABC 123');await fill('seller','Ejemplo & Cía.');await fill('price','55000000');await sel('pay','A crédito');await fill('terms','Entrega del 50 % y cinco cuotas iguales');await click('#next')
 await fill('reason','trasladar a los empleados');await sel('outcome','Por mayoría');await fill('votes','Dos votos a favor y una abstención');await sel('mode','Conjunta');await sel('sign1','Marta Prueba');await sel('sign2','Ramón Ejemplo');await fill('scope','suscribir la escritura de transferencia');await fill('source','Referencia privada');await tick('checked');await click('#next')
 const text=await paper();console.log('Completed:',await p.evaluate(()=>allIssues()))
 assert.match(text,/55.000.000/);assert.match(text,/firma conjunta/);assert.doesNotMatch(text,/EJEMPLO|Lapacho|Referencia privada|\[/)
 assert.equal(await p.evaluate(()=>allIssues().length),0);await save('custom.docx','#next')
 await act('files');await save('draft.json','#files [data-act=save]')
 await act('new');await l('#draftfile').setInputFiles('draft.json');await p.waitForFunction(()=>document.querySelector('#f-company').value==='Luz & Río S.A.')
 assert.equal(await paper(),text)
 await l('#draftfile').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});await l('#modal[open]').waitFor();await click('#modal .x');assert.equal(await paper(),text)
 await fill('company','<b>Santa María & Co.</b>');assert.match(await paper(),/<b>Santa/);assert.equal(await p.locator('#paper b b').count(),0)
 for(let width of [1100,911,768,420,390,360,320]){
 await p.setViewportSize({width,height:770});for(let k=0;k<5;k++){
 await step(k);const bad=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth||document.querySelector('.editor').scrollWidth>document.querySelector('.editor').clientWidth+1)
 if(bad)failures.push([width,k,'overflow'])
 }
 if(width<910){await click('.mobilebar [data-act=expand]');assert(await l('#preview').isVisible())
 if(width===390){await p.screenshot({path:'mobilePaper.png'});await p.pdf({path:'mobileprint.pdf',preferCSSPageSize:true})}
 await click('#expand')}
 }
 await p.setViewportSize({width:390,height:844});await step(0)
 await act('files');await act('sample');await act('accept');await step(2);await act('paste');await click('#filldemo');await click('#analyze');await p.screenshot({path:'mobilePaste.png'});await click('#modal .x')
 console.log('Issues',failures);assert.deepEqual(failures,[])
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
