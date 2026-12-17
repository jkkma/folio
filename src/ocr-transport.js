// Only a configured office server can enable Runpod. The browser always calls Folio.
export const cloudOcr = document.documentElement.dataset.ocrProvider === 'runpod'
export const scanNotice = cloudOcr
 ? 'Al escanear, se envía a Runpod por internet una imagen completa de cada página, incluidas las firmas y los datos personales. Si falla, la PC de la oficina intenta leerla localmente.'
 : 'El reconocimiento se realiza en este equipo.'
export const draftNotice = cloudOcr
 ? 'Al escanear, Runpod recibe las páginas. Para guardar tus datos en este equipo, usá'
 : 'Los datos no se envían a internet. Para retomarlos, usá'

export async function scanDocument(file,signal){
 let response
 const headers={'Content-Type':'application/octet-stream','X-Folio-OCR':'1'}
 if(cloudOcr)headers['X-Folio-Remote']='1'
 try{response=await fetch('/api/ocr',{method:'POST',headers,body:file,signal})}
 catch(e){if(e.name==='AbortError')throw e;throw new Error('No se pudo conectar con el escáner local. Verificá que esté iniciado.')}
 let data
 try{data=await response.json()}catch{throw new Error('La respuesta del escáner no es válida.')}
 if(!response.ok)throw new Error(typeof data?.detail==='string'?data.detail:'No se pudo procesar el documento.')
 if(!data||!Array.isArray(data.pages)||!data.pages.length||data.pages.length>5||data.pages.some(p=>!p||typeof p.image!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.image)||!Number.isFinite(p.width)||!Number.isFinite(p.height)||p.width<=0||p.height<=0||!Array.isArray(p.blocks)||p.blocks.some(b=>!b||typeof b.text!=='string')))throw new Error('La respuesta del escáner no es válida.')
 return data.pages
}
