<script setup>
import { computed } from 'vue'
import Icon from './Icon.vue'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const props = defineProps({ escritura: Boolean })
const emit = defineEmits(['command'])
const entries = [
  { key: 'save', label: 'Guardar borrador', icon: 'Save' },
  { key: 'open', label: 'Abrir borrador', icon: 'FolderOpen' },
  { key: 'sample', label: 'Restaurar ejemplo', icon: 'RotateCcw' },
  { key: 'local', label: 'Cómo usar Folio', icon: 'CircleHelp' },
]
const actions = computed(() => props.escritura ? entries.filter(item => item.key !== 'sample') : entries)
</script>

<template>
  <div class="filebox">
    <DropdownMenu :modal="false">
      <DropdownMenuTrigger as-child>
        <Button id="filebtn" type="button" variant="ghost" class="textbtn" data-act="files">
          <Icon name="FolderOpen" />Archivo <Icon name="ChevronDown" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent id="files" align="end" :side-offset="6" class="min-w-48">
        <DropdownMenuItem v-for="action in actions" :key="action.key" as-child>
          <button type="button" :data-act="escritura ? undefined : action.key" @click="escritura && emit('command', action.key)">
            <Icon :name="action.icon" />{{ action.label }}
          </button>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </div>
</template>
