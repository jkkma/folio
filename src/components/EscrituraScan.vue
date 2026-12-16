<script setup>
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import Icon from './Icon.vue'
import { Button } from '@/components/ui/button'
import { scanDocument } from '../ocr-transport.js'

const props = defineProps({
  targets: { type: Array, required: true },
  capacity: { type: Object, required: true },
})
const emit = defineEmits(['insert'])
const dialog = ref()
const fileInput = ref()
const file = shallowRef(null)
const pages = shallowRef([])
const pageIndex = ref(0)
const transcript = ref('')
const target = ref('')
const reviewed = ref(false)
const status = ref('')
const scanning = ref(false)
let controller = null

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
  pageIndex.value = 0
  transcript.value = ''
  target.value = ''
  reviewed.value = false
  status.value = ''
}
function close() {
  fileInput.value.value = ''
  file.value = null
  resetResult()
}
function select(event) {
  file.value = event.target.files[0] ?? null
  resetResult()
}
async function scan() {
  if (!file.value || scanning.value) return
  resetResult()
  if (!file.value.size || file.value.size > 16 * 1024 * 1024) {
    status.value = 'El archivo debe tener contenido y pesar como máximo 16 MiB.'
    return
  }
  if (!/\.(?:pdf|png|jpe?g)$/i.test(file.value.name)) {
    status.value = 'Elegí un archivo JPG, PNG o PDF.'
    return
  }
  const request = new AbortController()
  controller = request
  scanning.value = true
  status.value = 'Reconociendo texto en este equipo…'
  try {
    const read = await scanDocument(file.value, request.signal)
    if (controller !== request) return
    pages.value = read
    transcript.value = read.map(page => page.blocks.map(block => block.text).join('\n')).join('\n\n').trim()
    status.value = transcript.value ? 'Revisá la transcripción antes de insertarla.' : 'No se reconoció texto en el documento.'
  } catch (error) {
    if (controller === request) status.value = error.message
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
  <Button type="button" variant="outline" class="btn outline" @click="dialog.showModal()">
    <Icon name="FileText" />Escanear documento
  </Button>
  <dialog ref="dialog" class="escritura-scan" aria-labelledby="escritura-scan-heading" @close="close">
    <div class="escritura-dialog">
      <h2 id="escritura-scan-heading">Transcribir documento</h2>
      <p>Elegí una imagen JPG o PNG, o un PDF de hasta 5 páginas y 16 MiB.</p>
      <label for="escritura-scan-file">Documento</label>
      <input id="escritura-scan-file" ref="fileInput" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" @change="select" />
      <p class="help" role="status">{{ status }}</p>
      <div v-if="current" class="escritura-scan-grid">
        <div class="escritura-scan-source">
          <div class="escritura-scan-nav">
            <Button type="button" variant="ghost" :disabled="pageIndex === 0" @click="pageIndex--">Anterior</Button>
            <span>Página {{ pageIndex + 1 }} de {{ pages.length }}</span>
            <Button type="button" variant="ghost" :disabled="pageIndex === pages.length - 1" @click="pageIndex++">Siguiente</Button>
          </div>
          <img :src="current.image" :alt="'Página ' + (pageIndex + 1) + ' del documento'" />
        </div>
        <div>
          <label for="escritura-transcript">Transcripción para revisar</label>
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
        <Button v-else type="button" class="btn primary" :disabled="!file || scanning" @click="scan">Escanear</Button>
      </div>
    </div>
  </dialog>
</template>
