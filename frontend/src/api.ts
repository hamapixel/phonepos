export const auth = {
  getToken: () => sessionStorage.getItem('fonisugu_token'),
  setToken: (token: string) => sessionStorage.setItem('fonisugu_token', token),
  clear: () => sessionStorage.removeItem('fonisugu_token'),
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = auth.getToken()
  const isForm = options.body instanceof FormData
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      ...(!isForm && options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Token ${token}` } : {}),
      ...options.headers,
    },
  })
  if (!response.ok) {
    let detail = `Erreur HTTP ${response.status}`
    try {
      const data = await response.json() as Record<string, unknown>
      const value = data.detail || data.non_field_errors || Object.values(data)[0]
      detail = Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : JSON.stringify(value || data)
    } catch { /* Preserve HTTP message */ }
    if (response.status === 401) {
      auth.clear()
      window.dispatchEvent(new Event('fonisugu:expired'))
    }
    throw new Error(detail)
  }
  return await response.json() as T
}
export const json = (value: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(value) })
export const money = (value: string|number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Number(value)) + ' FCFA'
export const dateTime = (value: string) => new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })
export const unwrap = <T>(value: T[]|{results:T[]}): T[] => Array.isArray(value) ? value : value.results
