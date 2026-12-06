import { ref } from 'vue'
import { useToast } from './useToast'

/** Runs one request at a time for the whole page and reports the outcome in a toast. */
export function useApiAction() {
  const busy = ref(false)
  const toast = useToast()
  async function run<T>(action: () => Promise<T>, message?: string): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
    if (busy.value) return { ok: false, error: new Error('已有操作正在进行') }
    busy.value = true
    try {
      const value = await action()
      if (message) toast.add({ title: message })
      return { ok: true, value }
    } catch (error) {
      toast.add({ title: error instanceof Error ? error.message : '操作失败', color: 'error' })
      return { ok: false, error }
    } finally {
      busy.value = false
    }
  }
  return { busy, run }
}
