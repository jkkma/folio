import { recognizePages } from './webgpu.js'

// Only a configured office server can enable Runpod. The browser always calls Folio.
const settings = document.documentElement.dataset
export const cloudOcr = settings.ocrProvider === 'runpod'
const cpuReady = settings.ocrCpu !== 'false'
export const webgpuUnavailable = !globalThis.isSecureContext
 ? 'Para usar WebGPU, abrí la edición local de Folio en 127.0.0.1.'
 : !navigator.gpu
 ? 'Este navegador no tiene WebGPU habilitado.'
 : settings.ocrWebgpu !== 'true'
 ? 'Para habilitar la GPU local, instalá los archivos de WebGPU según las instrucciones del proyecto.'
 : ''
export function defaultScanMethod() {
 if (location.hash === '#webgpu' || !cpuReady) return 'webgpu'
 return cloudOcr ? 'runpod' : 'cpu'
}
export const scanMethods = [
 ...(cloudOcr ? [{ id: 'runpod', label: 'Runpod (por internet)', enabled: cpuReady }] : []),
 { id: 'cpu', label: cpuReady ? 'CPU local' : 'CPU local (no disponible)', enabled: cpuReady },
 { id: 'webgpu', label: 'GPU local (WebGPU)', enabled: !webgpuUnavailable },
]
export const scanNotice = cloudOcr
 ? 'Al escanear, se envía a Runpod por internet una imagen completa de cada página, incluidas las firmas y los datos personales. Si falla, la PC de la oficina intenta leerla localmente.'
 : 'El reconocimiento se realiza en este equipo.'
export const draftNotice = cloudOcr
 ? 'Al escanear, Runpod recibe las páginas. Para guardar tus datos en este equipo, usá'
 : 'Los datos no se envían a internet. Para retomarlos, usá'

export function canScan(method) {
 return scanMethods.some(option => option.id === method && option.enabled)
}

export function scanMethodNotice(method) {
 if (method === 'runpod') return scanNotice
 if (method === 'cpu') return cloudOcr ? 'El reconocimiento se realiza en la PC de la oficina.' : scanNotice
 if (webgpuUnavailable) return ''
 return cloudOcr
  ? 'La PC de la oficina prepara las páginas y tu navegador reconoce el texto con la GPU.'
  : 'Tu navegador reconoce el texto con la GPU de este equipo.'
}

export async function scanDocument(file,signal,method,onProgress){
 if(!canScan(method))throw new Error('El método de reconocimiento elegido no está disponible.')
 let response
 const headers={'Content-Type':'application/octet-stream','X-Folio-OCR':'1'}
 if(method==='runpod')headers['X-Folio-Remote']='1'
 if(method==='webgpu'){
  headers['X-Folio-Prepare']='1'
  onProgress?.('Preparando las páginas del documento…')
 }
 try{response=await fetch('/api/ocr',{method:'POST',headers,body:file,signal})}
 catch(e){if(e.name==='AbortError')throw e;throw new Error('No se pudo conectar con el escáner local. Verificá que esté iniciado.')}
 let data
 try{data=await response.json()}catch(e){if(e.name==='AbortError')throw e;throw new Error('La respuesta del escáner no es válida.')}
 if(!response.ok)throw new Error(typeof data?.detail==='string'?data.detail:'No se pudo procesar el documento.')
 if(!data||!Array.isArray(data.pages)||!data.pages.length||data.pages.length>5||data.pages.some(p=>!p||typeof p.image!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.image)||!Number.isFinite(p.width)||!Number.isFinite(p.height)||p.width<=0||p.height<=0||!Array.isArray(p.blocks)||p.blocks.some(b=>!b||typeof b.text!=='string')))throw new Error('La respuesta del escáner no es válida.')
 if(method!=='webgpu')return data.pages
 try{
  signal.throwIfAborted()
  return await recognizePages(data.pages,signal,onProgress)
 }catch(e){
  signal.throwIfAborted()
  if(e.name==='AbortError')throw e
  const fallback=cpuReady?' Elegí CPU local para volver a intentar.':''
  throw new Error((e.message||'No se pudo reconocer el texto con WebGPU.')+fallback,{cause:e})
 }
}
