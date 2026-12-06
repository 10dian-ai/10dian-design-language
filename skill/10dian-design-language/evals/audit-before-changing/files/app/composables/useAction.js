import { ref } from 'vue'
import { notify } from './notify'

export function useAction() {
  const busy = ref(false)
  async function run(action, message) {
    if (busy.value) return false
    busy.value = true
    try { await action(); if (message) notify(message); return true }
    catch (error) { notify(error.message || '操作失败', 'error'); return false }
    finally { busy.value = false }
  }
  return { busy, run }
}
