<script setup lang="ts">
import { ref, watch } from 'vue'
import { useEconomy } from './studio'
import { parseEconomyModel } from '@shared/gameAssets/economy/node'
const e = useEconomy()
const { l } = e
defineEmits<{ (event: 'import'): void }>()
const source = ref('')
const status = ref('')
const deleting = ref(false)
function reset() {
  source.value = JSON.stringify(e.attached, null, 2)
  status.value = ''
}
watch(() => e.attached, reset, { immediate: true })
function check(save: boolean) {
  try {
    const plan = parseEconomyModel(source.value)
    e.error = ''
    if (save) e.load(plan)
    else status.value = l('valid')
  } catch (err) {
    e.error = String(err)
  }
}
</script>
<template>
  <div class="eco-source eco-pad">
    <div class="eco-section-top">
      <div>
        <h3>{{ l('model') }} · economy@1</h3>
        <p class="eco-muted">{{ l('sourceHint') }}</p>
      </div>
      <div class="eco-flex eco-wrap">
        <button type="button" @click="$emit('import')">{{ l('import') }}</button>
        <button type="button" @click="reset">{{ l('reset') }}</button>
        <button type="button" @click="check(false)">{{ l('validate') }}</button>
        <button type="button" class="eco-primary" @click="check(true)">{{ l('apply') }}</button>
      </div>
    </div>
    <textarea
      v-model="source"
      data-source
      spellcheck="false"
      :aria-label="l('model')"
      @input="status = ''"
    />
    <div class="eco-flex">
      <span class="eco-gain" role="status">{{ status }}</span
      ><span class="eco-fill" />
      <button type="button" class="eco-danger" @click="deleting ? e.detach() : (deleting = true)">
        {{ l(deleting ? 'confirmDetach' : 'detach') }}
      </button>
      <button v-if="deleting" type="button" @click="deleting = false">{{ l('cancel') }}</button>
    </div>
  </div>
</template>
