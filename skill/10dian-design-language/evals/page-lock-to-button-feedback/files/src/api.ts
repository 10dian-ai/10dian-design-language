export interface ApiKey { id: string; name: string; enabled: boolean }
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
let keys: ApiKey[] = [{ id: 'k1', name: '主力', enabled: true }, { id: 'k2', name: '备用', enabled: false }, { id: 'k3', name: '测试', enabled: true }]
export const api = {
  async list(): Promise<ApiKey[]> { await wait(120); return keys.map(key => ({ ...key })) },
  async patch(id: string, change: Partial<ApiKey>): Promise<ApiKey> { await wait(220); keys = keys.map(key => key.id === id ? { ...key, ...change } : key); return keys.find(key => key.id === id)! },
  async remove(id: string): Promise<void> { await wait(130); keys = keys.filter(key => key.id !== id) },
}
