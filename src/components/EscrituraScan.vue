<script setup>
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import Icon from './Icon.vue'
import { Button } from '@/components/ui/button'
import { checkPhotoQuality } from '../photo-quality.js'
import { detectBold } from '../ocr-bold.js'
import { formatOcrPages } from '../ocr-format.js'
import { qualityMessage } from '../quality-message.js'
import { canScan, defaultScanMethod, scanDocument, scanMethodNotice, scanMethods, webgpuUnavailable } from '../ocr-transport.js'

const props = defineProps({
  targets: { type: Array, required: true },
  capacity: { type: Object, required: true },
})
const emit = defineEmits(['insert'])
const dialog = ref()
const fileInput = ref()
const file = shallowRef(null)
const method = ref(defaultScanMethod())
const pages = shallowRef([])
const pageIndex = ref(0)
const transcript = ref('')
const rawTranscript = ref('')
const suggestedTranscript = ref('')
const detectingBold = ref(false)
const target = ref('')
const reviewed = ref(false)
const status = ref('')
const scanning = ref(false)
const qualityWarning = ref('')
const selectedBlock = ref(null)
let quality = Promise.resolve()
let qualitySeq = 0
let controller = null

const highlight = computed(() => {
  const box = current.value?.blocks[selectedBlock.value]?.bbox
  const p = current.value
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) || !(p.width > 0 && p.height > 0) || box[0] < 0 || box[1] < 0 || box[2] <= box[0] || box[3] <= box[1] || box[2] > p.width || box[3] > p.height) return null
  return { left: box[0] / p.width * 100 + '%', top: box[1] / p.height * 100 + '%', width: (box[2] - box[0]) / p.width * 100 + '%', height: (box[3] - box[1]) / p.height * 100 + '%' }
})
const current = computed(() => pages.value[pageIndex.value])
const tooLong = computed(() => target.value && transcript.value.trim().length > props.capacity[target.value])
const allowInsert = computed(() => reviewed.value && target.value && transcript.value.trim() && !tooLong.value)

function cancel() {
  controller?.abort()
  controller = null
  scanning.value = false
}
function resetResult() {
  cancel()
  pages.value = []
  selectedBlock.value = null
  pageIndex.value = 0
  transcript.value = ''
  rawTranscript.value = ''
  suggestedTranscript.value = ''
  detectingBold.value = false
  target.value = ''
  reviewed.value = false
  status.value = ''
}
function open() {
  method.value = defaultScanMethod()
  dialog.value.showModal()
}
function close() {
  fileInput.value.value = ''
  file.value = null
  qualitySeq++
  qualityWarning.value = ''
  resetResult()
}
function select(event) {
  file.value = event.target.files[0] ?? null
  resetResult()
  qualityWarning.value = ''
  const selected = file.value, seq = ++qualitySeq
  quality = selected ? Promise.resolve().then(() => checkPhotoQuality(selected)).then(codes => { if (seq === qualitySeq) qualityWarning.value = qualityMessage(codes) }).catch(() => {}) : Promise.resolve()
}
async function scan() {
  if (!file.value || scanning.value || !canScan(method.value)) return
  resetResult()
  if (!file.value.size || file.value.size > 16 * 1024 * 1024) {
    status.value = 'El archivo debe tener contenido y pesar como máximo 16 MiB.'
    return
  }
  if (!/\.(?:pdf|png|jpe?g)$/i.test(file.value.name)) {
    status.value = 'Elegí un archivo JPG, PNG o PDF.'
    return
  }
  const selected = file.value, selectedMethod = method.value
  const request = new AbortController()
  controller = request
  scanning.value = true
  status.value = 'Comprobando la imagen en este equipo…'
  await Promise.race([quality, new Promise(resolve => setTimeout(resolve, 3000))])
  if (controller !== request || !dialog.value?.open) return
  status.value = selectedMethod === 'runpod' ? 'Reconociendo el texto…' : 'Reconociendo texto en este equipo…'
  try {
    const read = await scanDocument(selected, request.signal, selectedMethod, message => {
      if (controller === request && dialog.value?.open) status.value = message
    })
    if (controller !== request || !dialog.value?.open) return
    pages.value = read
    rawTranscript.value = formatOcrPages(read)
    transcript.value = rawTranscript.value
    status.value = transcript.value ? 'Revisá la transcripción antes de insertarla.' : 'No se reconoció texto en el documento.'
    detectingBold.value = true
    try {
      const detections = []
      for (const page of read) {
        if (controller !== request) return
        detections.push(await detectBold(page).catch(() => []))
      }
      if (controller === request) {
        suggestedTranscript.value = formatOcrPages(read, detections)
        if (transcript.value === rawTranscript.value && !reviewed.value) transcript.value = suggestedTranscript.value
      }
    } finally {
      if (controller === request) detectingBold.value = false
    }
  } catch (error) {
    if (controller === request && error.name !== 'AbortError') status.value = error.message
  } finally {
    if (controller === request) {
      controller = null
      scanning.value = false
    }
  }
}

function insert() {
  if (!allowInsert.value) return
  emit('insert', target.value, transcript.value.trim())
  dialog.value.close()
}

onUnmounted(cancel)
</script>

<template>
  <Button type="button" variant="outline" class="btn outline" @click="open">
    <Icon name="FileText" />Escanear documento
  </Button>
  <dialog ref="dialog" class="escritura-scan" aria-labelledby="escritura-scan-heading" @close="close">
    <div class="escritura-dialog">
      <h2 id="escritura-scan-heading">Transcribir documento</h2>
      <p>Elegí una imagen JPG o PNG, o un PDF de hasta 5 páginas y 16 MiB.</p>
      <label for="escritura-scan-file">Documento</label>
      <input id="escritura-scan-file" ref="fileInput" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" @change="select" />
      <div class="ocr-method">
        <label for="escritura-scan-method">Método de reconocimiento</label>
        <select id="escritura-scan-method" v-model="method" :disabled="scanning" aria-describedby="escritura-method-notice escritura-webgpu-notice" @change="resetResult">
          <option v-for="option in scanMethods" :key="option.id" :value="option.id" :disabled="!option.enabled">{{ option.label }}</option>
        </select>
        <p id="escritura-method-notice" class="helper" aria-live="polite">{{ scanMethodNotice(method) }}</p>
        <p id="escritura-webgpu-notice" class="helper">{{ webgpuUnavailable }}</p>
      </div>
      <p v-if="qualityWarning" class="quality-warning" role="status">{{ qualityWarning }}</p>
      <p class="help" role="status">{{ status }}</p>
      <div v-if="current" class="escritura-scan-grid">
        <div class="escritura-scan-source">
          <div class="escritura-scan-nav">
            <Button type="button" variant="ghost" :disabled="pageIndex === 0" @click="pageIndex--; selectedBlock = null">Anterior</Button>
            <span>Página {{ pageIndex + 1 }} de {{ pages.length }}</span>
            <Button type="button" variant="ghost" :disabled="pageIndex === pages.length - 1" @click="pageIndex++; selectedBlock = null">Siguiente</Button>
          </div>
          <div class="escritura-scan-frame"><img :src="current.image" :alt="'Página ' + (pageIndex + 1) + ' del documento'" /><span v-if="highlight" :style="highlight" aria-hidden="true"></span></div>
          <details><summary>Ubicar texto de esta página</summary><p class="help">Elegí un fragmento para verlo en el documento. La transcripción editable puede diferir.</p><div class="escritura-blocks"><button v-for="(block, index) in current.blocks" :key="index" type="button" class="paste" :disabled="!Array.isArray(block.bbox) || block.bbox.length !== 4 || !block.bbox.every(Number.isFinite) || !current.width || !current.height || block.bbox[0] < 0 || block.bbox[1] < 0 || block.bbox[2] <= block.bbox[0] || block.bbox[3] <= block.bbox[1] || block.bbox[2] > current.width || block.bbox[3] > current.height" @click="selectedBlock = index">{{ block.text }}</button></div></details>
        </div>
        <div>
          <label for="escritura-transcript">Transcripción para revisar</label>
          <p class="help">Las negritas detectadas son sugerencias y aparecen entre **asteriscos dobles**. Revisá y corregí el texto y el formato antes de insertarlos.</p>
          <div class="escritura-bold-actions">
            <Button v-if="suggestedTranscript && suggestedTranscript !== rawTranscript && transcript === rawTranscript" type="button" variant="outline" class="btn outline" @click="transcript = suggestedTranscript; reviewed = false">Volver a agregar negritas</Button>
            <Button v-if="suggestedTranscript && suggestedTranscript !== rawTranscript && transcript === suggestedTranscript" type="button" variant="outline" class="btn outline" @click="transcript = rawTranscript; reviewed = false">Quitar negritas sugeridas</Button>
            <span v-if="detectingBold" class="help" role="status">Buscando negritas…</span><span v-else-if="suggestedTranscript && suggestedTranscript !== rawTranscript && transcript !== rawTranscript && transcript !== suggestedTranscript" class="help">Para conservar tus cambios, corregí los asteriscos directamente en el texto.</span>
          </div>
          <textarea id="escritura-transcript" v-model="transcript" rows="9" @input="reviewed = false" />
          <label for="escritura-ocr-target">Agregar al final de</label>
          <select id="escritura-ocr-target" v-model="target">
            <option disabled value="">Elegir sección</option>
            <option v-for="item in targets" :key="item.key" :value="item.key">{{ item.label }}</option>
          </select>
          <label class="tick"><input v-model="reviewed" type="checkbox" />Revisé el texto con el documento.</label>
          <p v-if="tooLong" class="err" role="status">El texto supera el espacio disponible en esta sección.</p>
        </div>
      </div>
      <div class="dlgbtn">
        <Button type="button" variant="outline" class="btn outline" @click="dialog.close()">Cerrar</Button>
        <Button v-if="current" type="button" class="btn primary" :disabled="!allowInsert" @click="insert">Insertar texto</Button>
        <Button v-else type="button" class="btn primary" :disabled="!file || scanning || !canScan(method)" @click="scan">Escanear</Button>
      </div>
    </div>
  </dialog>
</template>
