<script setup>
import { ref, onMounted } from 'vue'
import { useAction } from '../composables/useAction'
import { api } from '../api'
const items = ref([])
const { busy, run } = useAction()
const refresh = async () => { items.value = await api.items() }
onMounted(refresh)
async function toggle(item) { if (await run(() => api.patch(item.id, { on: !item.on }), '已保存')) await refresh() }
async function moveUp(item) { if (await run(() => api.move(item.id, -1))) await refresh() }
async function remove(item) { if (await run(() => api.remove(item.id), '已删除')) await refresh() }
</script>
<template>
  <div class="page">
    <button class="button" :disabled="busy" @click="run(refresh, '已刷新')">刷新</button>
    <button class="button" :disabled="busy" @click="$emit('create')">新建</button>
    <div v-for="item in items" :key="item.id" class="row">
      <span>{{ item.name }}</span>
      <button class="switch" :disabled="busy" @click="toggle(item)" />
      <button class="button" :disabled="busy" @click="moveUp(item)">上移</button>
      <button class="button" :disabled="busy" @click="remove(item)">删除</button>
    </div>
  </div>
</template>
