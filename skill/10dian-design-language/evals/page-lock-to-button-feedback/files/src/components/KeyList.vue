<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, type ApiKey } from '../api'
import { useApiAction } from '../composables/useApiAction'

const keys = ref<ApiKey[]>([])
const { busy, run } = useApiAction()
async function refresh() { keys.value = await api.list() }
onMounted(refresh)

async function toggle(key: ApiKey) {
  const result = await run(() => api.patch(key.id, { enabled: !key.enabled }), '已保存')
  if (result.ok) await refresh()
}
async function remove(key: ApiKey) {
  const result = await run(() => api.remove(key.id), '已删除')
  if (result.ok) await refresh()
}
</script>

<template>
  <section class="key-list">
    <header><h2>API Key</h2><button class="button" :disabled="busy" @click="run(refresh, '已刷新')">刷新</button></header>
    <div v-for="key in keys" :key="key.id" class="key-row">
      <strong>{{ key.name }}</strong>
      <button class="switch" role="switch" :aria-checked="key.enabled" :disabled="busy" @click="toggle(key)" />
      <button class="button danger" :disabled="busy" @click="remove(key)">删除</button>
    </div>
  </section>
</template>

<style scoped>
.button { padding: 6px 12px; border: 1px solid #d8d1e4; border-radius: 10px; background: #fff; transition: background-color .15s; }
.button:hover { background: #faf9fd; }
.button:disabled, .switch:disabled { opacity: .45; }
.switch { width: 40px; height: 24px; border: 0; border-radius: 999px; background: #d9d3e4; transition: background-color .15s; }
.switch[aria-checked=true] { background: #ee86ac; }
</style>
