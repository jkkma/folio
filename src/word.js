// Minimal OOXML package, stored without compression so it works offline in a single HTML file.
const xml=v=>String(v).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function packageWord(files){
 const enc=new TextEncoder()
 function num(v,len){const n=new Uint8Array(len);for(let i=0;i<len;i++)n[i]=(v>>>(8*i))&255;return n}
 const w=v=>num(v,2),d=v=>num(v,4)
 const table=Array.from({length:256},(_,n)=>{for(let j=0;j<8;j++)n=(n&1)?(0xedb88320^(n>>>1)):(n>>>1);return n})
 const loc=[],central=[];let offset=0,sz=0
 for(const [path,content]of Object.entries(files)){
  const name=enc.encode(path),buf=enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+content)
  let crc=-1;for(const b of buf)crc=(crc>>>8)^table[(crc^b)&255];crc^=-1
  const entry=[w(20),w(0x800),w(0),w(0),w(33),d(crc),d(buf.length),d(buf.length),w(name.length),w(0)]
  loc.push(d(0x04034b50),...entry,name,buf)
  central.push(d(0x02014b50),w(20),...entry,w(0),w(0),w(0),d(0),d(offset),name)
  sz+=46+name.length;offset+=30+name.length+buf.length
 }
 const n=Object.keys(files).length
 return new Blob([...loc,...central,d(0x06054b50),w(0),w(0),w(n),w(n),d(sz),d(offset),w(0)],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})
}
function makeWord(m){
 const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
 const rels=rs=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rs.map(([id,type,target])=>'<Relationship Id="rId'+id+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>'
 const run=(s,b=false,breaks=false)=>'<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>'+(b?'<w:b/>':'')+'<w:i/><w:spacing w:val="-3"/><w:sz w:val="24"/></w:rPr>'+(breaks?xml(s).split(/\r?\n/).map(l=>'<w:t xml:space="preserve">'+l+'</w:t>').join('<w:br/>'):'<w:t xml:space="preserve">'+xml(s.replace(/\s*\n\s*/g,' '))+'</w:t>')+'</w:r>'
 const props='<w:keepNext w:val="0"/><w:keepLines w:val="0"/><w:pageBreakBefore w:val="0"/><w:widowControl w:val="0"/><w:spacing w:before="0" w:after="0" w:line="556" w:lineRule="exact"/><w:ind w:left="0" w:right="0" w:firstLine="0"/><w:jc w:val="both"/>'
 const para=(body,title=false)=>'<w:p><w:pPr>'+(title?props.replace('<w:spacing w:before=', '<w:tabs><w:tab w:val="right" w:leader="hyphen" w:pos="8895"/></w:tabs><w:spacing w:before='):props)+'</w:pPr>'+body+'</w:p>'
 const style='<w:styles xmlns:w="'+ns+'"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr>'+props+'</w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:i/><w:spacing w:val="-3"/><w:sz w:val="24"/></w:rPr></w:style></w:styles>'
 let content=''
 if(m.layoutCheck) content=para(run(m.layoutCheck,false,true))
 else {
  const title=m.blocks.find(b=>b.type==='title')
  content+=para((title?title.r.map(x=>run(x.s.toUpperCase(),true)).join(''):'')+'<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:b/><w:i/><w:spacing w:val="-3"/><w:sz w:val="24"/></w:rPr><w:tab/></w:r>',true)
  let body=m.banner?run(m.banner.toUpperCase()+((m.issues||[]).length?' · PENDIENTE DE REVISIÓN':'')+'. ',true):''
  for(const b of m.blocks.filter(b=>b.type!=='title')) body+=b.r.map(x=>run(x.s,b.type==='head'||x.b)).join('')+run(' ')
  if((m.signatures||[]).length)body+=run('Firmantes: ',true)+m.signatures.map(p=>run(p.join(' · '),true)).join(run('; '))+run('.')
  content+=para(body)
 }
 const doc='<w:document xmlns:w="'+ns+'"><w:body>'+content+'<w:sectPr><w:pgSz w:w="12240" w:h="18722"/><w:pgMar w:top="3572" w:right="680" w:bottom="1247" w:left="2665" w:header="720" w:footer="720" w:gutter="0"/><w:cols w:num="1" w:space="720"/><w:docGrid w:linePitch="360"/></w:sectPr></w:body></w:document>'
 const settings='<w:settings xmlns:w="'+ns+'"><w:mirrorMargins/><w:defaultTabStop w:val="708"/><w:autoHyphenation w:val="0"/></w:settings>'
 const types='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+[['document','document.main'],['styles','styles'],['settings','settings']].map(([x,t])=>'<Override PartName="/word/'+x+'.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'+t+'+xml"/>').join('')+'</Types>'
 return packageWord({'[Content_Types].xml':types,'_rels/.rels':rels([[1,'officeDocument','word/document.xml']]),'word/document.xml':doc,'word/_rels/document.xml.rels':rels([[1,'styles','styles.xml'],[2,'settings','settings.xml']]),'word/styles.xml':style,'word/settings.xml':settings})
}
export { makeWord }
