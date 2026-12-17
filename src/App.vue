<script setup>
import { nextTick, ref } from 'vue'
import Icon from './components/Icon.vue'
import FileMenu from './components/FileMenu.vue'
import EscrituraEditor from './EscrituraEditor.vue'
import { Button } from '@/components/ui/button'
import car from './car.svg?raw'
import { documentSteps } from './shell-state.js'
import { cloudOcr, draftNotice } from './ocr-transport.js'

const mode = ref('acta')
const escritura = ref(null)
const escrituraCommand = (key) => escritura.value.command(key)

async function selectMode(value) {
  mode.value = value
  document.title = value === 'acta' ? 'Folio · Compra de vehículo' : 'Folio · Escritura pública'
  await nextTick()
  window.dispatchEvent(new Event('resize'))
}
</script>

<template>
  <header class="top"><div class="bound topin">
   <div class="brand"><svg aria-hidden="true" viewBox="0 0 38 42" fill="currentColor"><path d="M4 6.7 31.5 1 28 6.6 8 11v26l-4 2.5z"/><path d="M10.7 13 35 7.8l-4.2 6.5-13.3 2.9v5.2l12.1-2.6-4.3 6.5-7.8 1.7v8.4l-6.8 4.1z"/></svg><span>Fol<span class="brand-io">io</span></span></div>
   <span class="brandtail">{{ mode === 'acta' ? 'Actas de directorio' : 'Escrituras públicas' }}</span>
   <div class="tools">
    <Button variant="ghost" class="textbtn local" type="button" :data-act="mode === 'acta' ? 'local' : undefined" :title="cloudOcr ? 'Privacidad del escaneo y los borradores' : 'Privacidad y uso sin conexión'" @click="mode === 'escritura' && escrituraCommand('local')"><Icon name="ShieldCheck" /><span>{{ cloudOcr ? 'Escaneo con Runpod' : 'Solo en este equipo' }}</span></Button>
    <FileMenu :escritura="mode === 'escritura'" @command="escrituraCommand" />
    <Button variant="outline" class="btn outline new" type="button" :data-act="mode === 'acta' ? 'new' : undefined" @click="mode === 'escritura' && escrituraCommand('new')"><Icon name="Plus" />{{ mode === 'acta' ? 'Nueva acta' : 'Nueva escritura' }}</Button>
   </div></div>
  </header>
  <div class="bound folio-modes" role="group" aria-label="Tipo de documento">
    <Button type="button" variant="ghost" class="btn" :aria-pressed="mode === 'acta'" @click="selectMode('acta')">Acta de directorio</Button>
    <Button type="button" variant="ghost" class="btn" :aria-pressed="mode === 'escritura'" @click="selectMode('escritura')">Escritura pública</Button>
  </div>
  <EscrituraEditor v-show="mode === 'escritura'" ref="escritura" />
  <div v-show="mode === 'acta'" class="acta-mode">
  <div class="bound main" id="content">
   <div class="mast">
    <div class="title"><div class="car" v-html="car"></div><div class="titletext"><h1>Compra de vehículo</h1><span id="example" title="Todos los datos iniciales son ficticios">Ejemplo</span></div></div>
    <div class="actions"><Button variant="outline" class="btn outline copy" type="button" data-act="copy" title="Copiar texto del acta"><Icon name="Copy" /><span>Copiar texto</span></Button>
     <Button variant="default" class="btn primary download" type="button" data-act="doc"><Icon name="Download" />Descargar Word</Button>
    </div>
   </div>
   <div class="workspace">
    <section class="editor panel" aria-label="Formulario del acta">
      <nav id="steps" aria-label="Pasos de redacción">
        <Button
          v-for="(item, index) in documentSteps"
          :key="item.label"
          variant="ghost"
          data-act="jump"
          :data-step="index"
          :aria-current="item.active ? 'step' : undefined"
          :class="{ past: item.complete }"
        >
          <b><Icon v-if="item.complete" name="Check" /><template v-else>{{ index + 1 }}</template></b>{{ item.label }}
        </Button>
      </nav>
      <form id="form" action="#" method="post" autocomplete="off" novalidate aria-labelledby="stepname">
         <div id="fields"></div>
         <div class="stepfoot">
          <Button variant="ghost" type="button" id="back" class="textbtn" data-act="back"></Button>
          <Button variant="default" class="btn primary" id="next" type="submit"></Button>
         </div>
      </form>
    </section>
    <section class="preview panel" id="preview" aria-label="Vista previa aproximada del acta">
     <div class="bar"><div class="leftbar"><Icon name="Eye" /><h2 title="Vista aproximada. Word determina la paginación final.">Vista previa</h2></div>
      <div class="rightbar">
       <button type="button" data-act="out" title="Reducir" aria-label="Reducir"><Icon name="Minus" /></button>
       <button id="zoom" type="button" data-act="fit" title="Restablecer tamaño" aria-label="Restablecer tamaño">100%</button>
       <button type="button" data-act="in" title="Ampliar" aria-label="Ampliar"><Icon name="Plus" /></button>
       <div class="divider"></div>
       <button type="button" data-act="print" title="Imprimir o guardar en PDF" aria-label="Imprimir o guardar en PDF"><Icon name="Printer" /></button>
       <button id="expand" type="button" data-act="expand" title="Pantalla completa" aria-label="Pantalla completa"><Icon name="Maximize2" /></button>
      </div>
     </div>
     <div class="desk" id="desk" tabindex="0" aria-label="Texto del borrador"><div id="wrap"><article id="paper"></article></div></div>
     <div class="mobiletools"><Button variant="outline" type="button" class="btn outline" data-act="copy"><Icon name="Copy" />Copiar</Button><Button variant="default" type="button" class="btn primary" data-act="doc"><Icon name="Download" />Descargar Word</Button></div>
    </section>
   </div>
   <div class="footnote"><Icon name="LockKeyhole" /> <span>{{ draftNotice }} <b>Archivo → Guardar borrador</b>.</span></div>
  </div>
  <div class="mobilebar"><Button variant="outline" type="button" class="btn outline" data-act="expand"><Icon name="Eye" />Vista previa</Button><Button variant="default" type="button" class="btn primary" data-act="doc"><Icon name="Download" />Descargar Word</Button></div>
  </div>
  <input id="draftfile" type="file" hidden accept=".json,application/json">
  <dialog id="modal" aria-labelledby="dialogtitle"><div id="dialogcontent"></div></dialog>
  <div id="toast" role="status" aria-live="polite" hidden></div>
  <div id="speech" class="sr" aria-live="polite"></div>
</template>

<style>
.brand-io {
  color: #000000;
}
</style>
