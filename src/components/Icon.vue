<script setup>
defineProps({ name: { type: String, required: true } })
</script>

<template>
  <svg class="ico" aria-hidden="true"><use :href="'#ic-' + name" /></svg>
</template>
