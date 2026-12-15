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
 const run=(s,b=false,ex='')=>'<w:r><w:rPr>'+(b?'<w:b/>':'')+ex+'</w:rPr>'+xml(s).split(/\r?\n/).map(l=>'<w:t xml:space="preserve">'+l+'</w:t>').join('<w:br/>')+'</w:r>'
 const para=(body,props='')=>'<w:p><w:pPr>'+props+'</w:pPr>'+body+'</w:p>'
 const center='<w:jc w:val="center"/>'
 const stay='<w:keepNext/><w:keepLines/>'
 const small='<w:sz w:val="19"/><w:color w:val="794051"/>'
 const style='<w:styles xmlns:w="'+ns+'"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:widowControl/><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:lang w:val="es-PY"/></w:rPr></w:style></w:styles>'
 let doc='<w:document xmlns:w="'+ns+'" xmlns:r="'+rel+'"><w:body>'
 for(const [idx,b] of m.blocks.entries()){
 const heading=b.type!=='p'
 const r=b.r.map(x=>run(x.s,heading||x.b,b.type==='title'?'<w:sz w:val="28"/><w:u w:val="single"/>':x.missing?'<w:color w:val="812941"/><w:highlight w:val="yellow"/>':'')).join('')
 doc+=para(r,heading?stay+'<w:spacing w:before="85" w:after="155"/>'+center:(idx===m.blocks.length-1&&m.signatures.length?stay:'')+'<w:jc w:val="both"/>')
 }
 if(m.signatures.length){
 const tableWidth=8730,cols=2
 const cell=(person,width)=>'<w:tc><w:tcPr><w:tcW w:w="'+width+'" w:type="dxa"/>'+(width===tableWidth?'<w:gridSpan w:val="2"/>':'')+'</w:tcPr>'+para(run('______________________',false,'<w:sz w:val="21"/>')+person.map((part,j)=>'<w:r><w:br/></w:r>'+run(part,j===0,'<w:sz w:val="22"/>')).join(''),'<w:keepLines/><w:spacing w:before="760" w:after="70" w:line="252" w:lineRule="auto"/>'+center)+'</w:tc>'
 doc+='<w:tbl><w:tblPr><w:tblW w:w="'+tableWidth+'" w:type="dxa"/>'+center+'<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="4365"/><w:gridCol w:w="4365"/></w:tblGrid>'
 for(let i=0;i<m.signatures.length;i+=cols){
 const row=m.signatures.slice(i,i+cols)
 doc+='<w:tr><w:trPr><w:cantSplit/></w:trPr>'+row.map(s=>cell(s,tableWidth/row.length)).join('')+'</w:tr>'
 }
 doc+='</w:tbl>'+para('','<w:spacing w:after="0" w:line="20" w:lineRule="exact"/>')
 }
 doc+='<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1588" w:bottom="1300" w:left="1588" w:header="635" w:footer="620" w:gutter="0"/></w:sectPr></w:body></w:document>'
 const header='<w:hdr xmlns:w="'+ns+'">'+para(run(m.banner.toUpperCase()+(m.issues.length?' · PENDIENTE DE REVISIÓN':''),true,small),'<w:jc w:val="right"/>')+'</w:hdr>'
 const footer='<w:ftr xmlns:w="'+ns+'">'+para(run('Página ',false,'<w:sz w:val="20"/>')+'<w:fldSimple w:instr=" PAGE ">'+run('1',false,'<w:sz w:val="20"/>')+'</w:fldSimple>',center)+'</w:ftr>'
 const types='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+['document','styles','header','footer'].map(x=>'<Override PartName="/word/'+x+'.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'+(x==='document'?'document.main':x)+'+xml"/>').join('')+'</Types>'
 return packageWord({'[Content_Types].xml':types,'_rels/.rels':rels([[1,'officeDocument','word/document.xml']]),'word/document.xml':doc,'word/_rels/document.xml.rels':rels([[1,'styles','styles.xml'],[2,'header','header.xml'],[3,'footer','footer.xml']]),'word/styles.xml':style,'word/header.xml':header,'word/footer.xml':footer})
}
