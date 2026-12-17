<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import Icon from './components/Icon.vue'
import EscrituraScan from './components/EscrituraScan.vue'
import { cloudOcr, draftNotice, scanNotice } from './ocr-transport.js'
import { Button } from '@/components/ui/button'
import { makeWord } from './word.js'

const identity = [
  { key: 'number', label: 'Número de escritura', prefix: 'ESCRITURA NÚMERO', present: /^escritura\b/i, placeholder: 'Ej. 024', max: 60 },
  { key: 'folio', label: 'Folio', prefix: 'FOLIO', present: /^folio\b/i, placeholder: 'Ej. 008', max: 60 },
  { key: 'register', label: 'Registro o sección', prefix: 'REGISTRO', present: /^(?:registro|secci[oó]n|serie)\b/i, placeholder: 'Ej. Sección A', max: 150 },
]
const narrative = [
  { key: 'appearance', label: 'Lugar, fecha y comparecencia', placeholder: 'Lugar y fecha, escribanía e identificación de las partes.' },
  { key: 'clauses', label: 'Declaraciones y cláusulas', placeholder: 'Redactá el contenido y las cláusulas de la escritura.' },
  { key: 'closing', label: 'Lectura, firmas y cierre', placeholder: 'Incorporá el cierre, la atestación y los datos de copia que correspondan.' },
]
const narrativeLimit = 50000
const localOcr = document.documentElement.dataset.ocr === 'true'
const limits = Object.fromEntries([
  ['title', 240],
  ...identity.map(item => [item.key, item.max]),
  ...narrative.map(item => [item.key, narrativeLimit]),
])
const blank = () => Object.fromEntries(Object.keys(limits).map(key => [key, '']))
const data = ref(blank())
const saved = ref(JSON.stringify(data.value))
const dirty = computed(() => JSON.stringify(data.value) !== saved.value)
const file = ref()
const title = ref()
const prompt = ref()
const note = ref('')
const dialogText = ref(null)
const busy = ref(false)
const activeField = ref(null)
let confirmedAction = null

function emphasis(text) {
  const flat = text.trim().replace(/\s+/g, ' ')
  return flat.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(chunk => chunk.startsWith('**') && chunk.endsWith('**') && chunk.length > 4
    ? { s: chunk.slice(2, -2), b: true } : { s: chunk })
}

const heading = computed(() => data.value.title.trim().replace(/\s+/g, ' ').toLocaleUpperCase('es-PY'))
const body = computed(() => {
  const ids = identity.flatMap(({ key, prefix, present }) => {
    const value = data.value[key].trim()
    if (!value) return []
    const text = present.test(value) ? value : `${prefix} ${value}`
    return [{ s: text, b: true }, { s: /[.!?]$|\.-$/.test(value) ? ' ' : '.- ' }]
  })
  const prose = narrative.flatMap(({ key }) => data.value[key].trim() ? [...emphasis(data.value[key]), { s: ' ' }] : [])
  return [...ids, ...prose]
})
const canExport = computed(() => Boolean(heading.value && body.value.length))
const scanCapacity = computed(() => Object.fromEntries(narrative.map(({ key }) =>
  [key, narrativeLimit - data.value[key].length - (data.value[key].trim() ? 2 : 0)])))

function insertTranscript(key, text) {
  if (!Object.hasOwn(scanCapacity.value, key) || text.length > scanCapacity.value[key]) return
  data.value[key] += (data.value[key].trim() ? '\n\n' : '') + text
  note.value = 'Texto agregado a la escritura.'
}

async function boldSelection() {
  const field = activeField.value
  if (!field?.isConnected) return
  const key = field.name
  const start = field.selectionStart
  const end = field.selectionEnd
  const value = data.value[key]
  const selected = value.slice(start, end)
  if (value.slice(start - 2, start) === '**' && value.slice(end, end + 2) === '**') {
    data.value[key] = value.slice(0, start - 2) + selected + value.slice(end + 2)
    await nextTick()
    field.setSelectionRange(start - 2, end - 2)
  } else if (/^\*\*[^*]*\*\*$/.test(selected)) {
    data.value[key] = value.slice(0, start) + selected.slice(2, -2) + value.slice(end)
    await nextTick()
    field.setSelectionRange(start, end - 4)
  } else if (value.length + 4 <= limits[key]) {
    data.value[key] = value.slice(0, start) + '**' + selected + '**' + value.slice(end)
    await nextTick()
    field.setSelectionRange(start + 2, end + 2)
  }
  field.focus()
}

function keyBold(event) {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
    event.preventDefault()
    boldSelection()
  }
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

function save() {
  const payload = JSON.stringify({ format: 'folio-escritura', version: 1, data: data.value }, null, 2)
  download(new Blob([payload], { type: 'application/json' }), 'Folio-escritura-borrador.json')
  saved.value = JSON.stringify(data.value)
  note.value = 'Borrador guardado.'
}

function exportWord() {
  if (!canExport.value) return
  const blocks = [
    { type: 'title', r: [{ s: heading.value, b: true }] },
    { type: 'p', r: body.value },
  ]
  download(makeWord({ blocks, signatures: [] }), 'Folio-escritura.docx')
  note.value = 'Documento Word preparado.'
}

function showPrompt(title, message, button, action = null) {
  dialogText.value = { title, message, button }
  confirmedAction = action
  prompt.value.showModal()
}

function changeDraft(title, button, action) {
  if (dirty.value) showPrompt(title, 'Los cambios sin guardar de esta escritura se perderán.', button, action)
  else action()
}

function confirm() {
  const action = confirmedAction
  prompt.value.close()
  action?.()
}

function applyDraft(value) {
  data.value = value
  saved.value = JSON.stringify(value)
  activeField.value = null
  nextTick(() => title.value?.focus())
}

async function readDraft(event) {
  const picked = event.target.files[0]
  event.target.value = ''
  if (!picked) return
  busy.value = true
  try {
    if (picked.size > 1_000_000) throw Error('size')
    const draft = JSON.parse(await picked.text())
    if (draft?.format !== 'folio-escritura' || draft.version !== 1 || !draft.data || Array.isArray(draft.data)) throw Error('format')
    const fields = Object.entries(limits).map(([key, max]) => {
      const value = draft.data[key]
      if (typeof value !== 'string' || value.length > max) throw Error('field')
      return [key, value]
    })
    const value = Object.fromEntries(fields)
    changeDraft('¿Abrir esta escritura?', 'Abrir borrador', () => {
      applyDraft(value)
      note.value = 'Borrador abierto.'
    })
  } catch {
    showPrompt('No se pudo abrir el borrador', 'Elegí un archivo .json guardado desde el editor de escrituras de Folio.', 'Cerrar')
  } finally {
    busy.value = false
  }
}

function command(key) {
  if (busy.value) return
  if (key === 'save') save()
  if (key === 'open') file.value.click()
  if (key === 'new') changeDraft('¿Empezar una nueva escritura?', 'Empezar en blanco', () => {
    applyDraft(blank())
    note.value = ''
  })
  if (key === 'local') showPrompt('Cómo usar el editor de escrituras', 'Redactá la escritura y comprobá el texto en la vista previa. Guardá el borrador para seguir editándolo en Folio o descargá una copia editable en Word.' + (cloudOcr ? ' ' + scanNotice : ''), 'Cerrar')
}

function beforeUnload(event) {
  if (dirty.value) {
    event.preventDefault()
    event.returnValue = true
  }
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))
defineExpose({ command })
</script>

<template>
  <main class="bound main escritura-main" aria-labelledby="escritura-heading">
    <div class="mast escritura-mast">
      <div class="title">
        <Icon name="FilePenLine" />
        <h1 id="escritura-heading">Escritura pública</h1>
      </div>
      <Button type="button" class="btn primary escritura-download" :disabled="!canExport" @click="exportWord">
        <Icon name="Download" />Descargar Word
      </Button>
    </div>

    <div class="workspace escritura-workspace">
      <section class="panel escritura-form" aria-label="Redacción de la escritura">
        <label for="escritura-title">Título del acto</label>
        <input id="escritura-title" ref="title" v-model="data.title" :maxlength="limits.title" autocomplete="off" placeholder="Acto, partes y roles" />
        <div class="escritura-identification">
          <div v-for="item in identity" :key="item.key">
            <label :for="'escritura-' + item.key">{{ item.label }}</label>
            <input :id="'escritura-' + item.key" v-model="data[item.key]" :maxlength="item.max" :placeholder="item.placeholder" autocomplete="off" />
          </div>
        </div>
        <div class="escritura-format">
          <EscrituraScan v-if="localOcr" :targets="narrative" :capacity="scanCapacity" @insert="insertTranscript" />
          <Button type="button" variant="outline" class="btn outline" :disabled="!activeField" @mousedown.prevent @click="boldSelection">
            <b aria-hidden="true">B</b> Negrita
          </Button>
          <span id="escritura-format-help" class="help">Seleccioná el texto o escribilo entre **asteriscos dobles**.</span>
        </div>
        <div v-for="item in narrative" :key="item.key" class="escritura-section">
          <label :for="'escritura-' + item.key">{{ item.label }}</label>
          <textarea
            :id="'escritura-' + item.key"
            v-model="data[item.key]"
            :name="item.key"
            :placeholder="item.placeholder"
            :maxlength="narrativeLimit"
            aria-describedby="escritura-format-help"
            rows="4"
            @focus="activeField = $event.target"
            @keydown="keyBold"
          />
        </div>
        <p class="escritura-status help" role="status">{{ note }}</p>
      </section>

      <section class="panel escritura-preview" aria-labelledby="escritura-preview-heading">
        <div class="bar"><div class="leftbar"><Icon name="Eye" /><h2 id="escritura-preview-heading" title="Vista aproximada. Word determina la paginación final.">Vista previa</h2></div></div>
        <div class="escritura-desk">
          <article class="escritura-paper" aria-label="Texto de la escritura">
            <p v-if="heading" class="escritura-title">{{ heading }} <span class="escritura-leader" aria-hidden="true"></span></p>
            <p v-if="body.length"><template v-for="(run, index) in body" :key="index"><strong v-if="run.b">{{ run.s }}</strong><template v-else>{{ run.s }}</template></template></p>
            <p v-if="!heading && !body.length" class="escritura-empty">El texto aparecerá al completar la escritura.</p>
          </article>
        </div>
      </section>
    </div>
    <div class="footnote"><Icon name="LockKeyhole" /><span>{{ draftNotice }} <b>Archivo → Guardar borrador</b>.</span></div>
    <input ref="file" type="file" hidden accept=".json,application/json" data-escritura-file @change="readDraft" />
    <dialog ref="prompt" aria-labelledby="escritura-dialog-title" @close="confirmedAction = null">
      <div v-if="dialogText" class="escritura-dialog">
        <h2 id="escritura-dialog-title">{{ dialogText.title }}</h2>
        <p>{{ dialogText.message }}</p>
        <div class="dlgbtn">
          <Button v-if="confirmedAction" type="button" variant="outline" class="btn outline" @click="prompt.close()">Cancelar</Button>
          <Button type="button" class="btn primary" @click="confirm">{{ dialogText.button }}</Button>
        </div>
      </div>
    </dialog>
  </main>
</template>

<style src="./escritura.css"></style>
