// Local OCR transport; the caller owns cancellation and the lifetime of returned pages.
export async function scanDocument(file,signal){
 let response
 try{response=await fetch('/api/ocr',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Folio-OCR':'1'},body:file,signal})}
 catch(e){if(e.name==='AbortError')throw e;throw new Error('No se pudo conectar con el escáner local. Verificá que esté iniciado.')}
 let data
 try{data=await response.json()}catch{throw new Error('La respuesta del escáner no es válida.')}
 if(!response.ok)throw new Error(typeof data?.detail==='string'?data.detail:'No se pudo procesar el documento.')
 if(!data||!Array.isArray(data.pages)||!data.pages.length||data.pages.length>5||data.pages.some(p=>!p||typeof p.image!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.image)||!Number.isFinite(p.width)||!Number.isFinite(p.height)||p.width<=0||p.height<=0||!Array.isArray(p.blocks)||p.blocks.some(b=>!b||typeof b.text!=='string')))throw new Error('La respuesta del escáner no es válida.')
 return data.pages
}
