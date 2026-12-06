<script setup>
import { reactive } from 'vue'
import { useAction } from '../composables/useAction'
import { api } from '../api'
const form = reactive({ name: '', notify: true })
const { busy, run } = useAction()
const save = () => run(() => api.saveSettings(form), '设置已保存')
const importFile = async event => { const text = await event.target.files[0].text(); await run(() => api.importConfig(JSON.parse(text)), '已导入') }
</script>
<template>
  <form class="card" @submit.prevent="save">
    <input v-model="form.name" :disabled="busy">
    <label><input v-model="form.notify" type="checkbox" :disabled="busy"> 通知</label>
    <label class="button">选择文件<input type="file" hidden :disabled="busy" @change="importFile"></label>
    <button class="button" :disabled="busy">保存</button>
    <button type="button" class="button" :disabled="busy" @click="$emit('reset')">恢复默认</button>
  </form>
</template>
