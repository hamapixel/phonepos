import type { CartItem, CatalogItem, Sale } from './types'
import { api, json } from './api'

export type LocalSalePayload = {
  idempotency_key: string
  client: number | null
  discount: number
  amount_paid: number
  expected_total: number
  method: string
  items: { product_id: number; phone_unit_id: number | null; quantity: number }[]
}
export type LocalOperation = {
  id: string
  userId: number
  createdAt: string
  status: 'pending' | 'conflict' | 'resolved'
  reason?: string
  payload: LocalSalePayload
  lines: { key: string; kind: 'phone' | 'accessory'; productId: number; phoneUnitId: number | null; name: string; imei: string; quantity: number; unitPrice: number }[]
  total: number
  clientName: string
}
export type SyncOutcome = { accepted: Sale[]; conflicts: number; pending: number }
type ClientsCache = { id: number; name: string }[]

const DB = 'fonisugu-offline-p04'
const VERSION = 1
const activeSync = new Map<number, Promise<SyncOutcome>>()

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('Stockage local indisponible sur cet appareil.')); return }
    const req = indexedDB.open(DB, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('catalog')) db.createObjectStore('catalog')
      if (!db.objectStoreNames.contains('clients')) db.createObjectStore('clients')
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('Impossible d’ouvrir le stockage local.'))
    req.onblocked = () => reject(new Error('Fermez les autres onglets FoniSugu puis réessayez.'))
  })
}

async function getValue<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly')
    const req = tx.objectStore(storeName).get(key)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error)
    tx.oncomplete = () => db.close()
    tx.onabort = () => { db.close(); reject(tx.error) }
  })
}

async function saveValue(storeName: string, key: string, value: unknown): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    tx.objectStore(storeName).put(value, key)
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => { db.close(); reject(tx.error) }
    tx.onabort = () => { db.close(); reject(tx.error) }
  })
}

export const cacheCatalog = (userId: number, rows: CatalogItem[]) => saveValue('catalog', String(userId), rows)
export const cachedCatalog = async (userId: number): Promise<CatalogItem[]> =>
  (await getValue<CatalogItem[]>('catalog', String(userId))) ?? []

export const cacheClients = (userId: number, clients: ClientsCache) => saveValue('clients', String(userId), clients)
export const cachedClients = async (userId: number): Promise<ClientsCache> =>
  (await getValue<ClientsCache>('clients', String(userId))) ?? []

export async function listOperations(userId: number): Promise<LocalOperation[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('outbox', 'readonly')
    const req = tx.objectStore('outbox').getAll()
    req.onsuccess = () => resolve((req.result as LocalOperation[])
      .filter(op => op.userId === userId)
      .sort((a,b) => a.createdAt.localeCompare(b.createdAt)))
    req.onerror = () => reject(req.error)
    tx.oncomplete = () => db.close()
    tx.onabort = () => { db.close(); reject(tx.error) }
  })
}

function active(operations: LocalOperation[]) {
  return operations.filter(op => op.status !== 'resolved')
}

export function availableAfterLocalReservations(catalog: CatalogItem[], operations: LocalOperation[]): CatalogItem[] {
  const reservedUnits = new Set<number>()
  const quantities = new Map<number, number>()
  for (const op of active(operations)) for (const line of op.lines) {
    if (line.kind === 'phone' && line.phoneUnitId !== null) reservedUnits.add(line.phoneUnitId)
    if (line.kind === 'accessory') quantities.set(line.productId, (quantities.get(line.productId) ?? 0) + line.quantity)
  }
  return catalog.map(item => {
    if (item.kind === 'phone') return { ...item, stock: item.phone_unit_id !== null && reservedUnits.has(item.phone_unit_id) ? 0 : item.stock }
    return { ...item, stock: Math.max(0, item.stock - (quantities.get(item.product_id) ?? 0)) }
  }).filter(item => item.stock > 0)
}

/** Atomic local reservation (same device/tabs), not a remote server stock guarantee. */
export async function queueSale(
  userId: number,
  payload: LocalSalePayload,
  cart: CartItem[],
  total: number,
  clientName: string
): Promise<LocalOperation> {
  if (!cart.length) throw new Error('Panier vide.')
  if (payload.method !== 'cash') throw new Error('Hors ligne : espèces uniquement. Le Mobile Money doit être confirmé en ligne.')
  if (!Number.isInteger(payload.amount_paid) || !Number.isInteger(payload.discount) || payload.amount_paid < 0 || payload.amount_paid > total) throw new Error('Paiement local non valide.')
  if (total > payload.amount_paid && !payload.client) throw new Error('Un client déjà enregistré est nécessaire pour une vente à crédit.')
  const op: LocalOperation = {
    id: payload.idempotency_key, userId, createdAt: new Date().toISOString(), status:'pending',
    payload, total, clientName,
    lines: cart.map(x => ({
      key:x.key,kind:x.kind,productId:x.product_id,phoneUnitId:x.phone_unit_id,
      name:x.name, imei:x.kind==='phone'?x.code:'', quantity:x.quantity,unitPrice:x.price,
    })),
  }
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['outbox', 'catalog'], 'readwrite')
    const outbox = tx.objectStore('outbox')
    let result = op
    const existingRequest = outbox.get(op.id)
    existingRequest.onsuccess = () => {
      if (existingRequest.result) { result = existingRequest.result as LocalOperation; return }
      const queueRequest = outbox.getAll()
      const catalogRequest = tx.objectStore('catalog').get(String(userId))
      let operations: LocalOperation[] | null = null
      let base: CatalogItem[] | null = null
      const verify = () => {
        if (operations === null || base === null) return
        const available = availableAfterLocalReservations(base, operations.filter(x => x.userId === userId))
        for (const line of op.lines) {
          const stock = available.find(x => x.key === line.key)
          if (!stock || stock.stock < line.quantity) {
            reject(new Error('Stock local insuffisant ou IMEI déjà réservé sur ce poste.'))
            tx.abort()
            return
          }
        }
        outbox.add(op)
      }
      queueRequest.onsuccess = () => { operations = queueRequest.result as LocalOperation[]; verify() }
      catalogRequest.onsuccess = () => { base = catalogRequest.result as CatalogItem[] ?? []; verify() }
    }
    tx.oncomplete = () => { db.close(); resolve(result) }
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Réservation locale annulée.')) }
    tx.onerror = () => { db.close(); reject(tx.error ?? new Error('Impossible de conserver la vente locale.')) }
  })
}

async function applySyncResult(userId: number, results: { idempotency_key: string; state: string; reason?: string; sale?: Sale }[]) {
  const db = await openDb()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('outbox', 'readwrite')
    const outbox = tx.objectStore('outbox')
    for (const entry of results) {
      const req = outbox.get(entry.idempotency_key)
      req.onsuccess = () => {
        const local = req.result as LocalOperation | undefined
        if (!local || local.userId !== userId || local.status !== 'pending') return
        if (entry.state === 'accepted') outbox.delete(local.id)
        else outbox.put({ ...local, status:'conflict', reason: entry.reason || 'Conflit de synchronisation.' })
      }
    }
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => { db.close(); reject(tx.error) }
    tx.onabort = () => { db.close(); reject(tx.error) }
  })
}

async function syncImpl(userId: number): Promise<SyncOutcome> {
  if (!navigator.onLine) throw new Error('Réseau indisponible. Les ventes locales sont conservées.')
  const pending = (await listOperations(userId)).filter(x => x.status === 'pending')
  const accepted: Sale[] = []
  let conflicts = 0
  for (let offset = 0; offset < pending.length; offset += 20) {
    const batch = pending.slice(offset, offset + 20)
    const response = await api<{results:{idempotency_key:string;state:string;reason?:string;sale?:Sale}[]}>(
      '/sync/sales/', json({operations:batch.map(x => x.payload)}))
    if (!Array.isArray(response.results) || response.results.length !== batch.length) throw new Error('Réponse de synchronisation incomplète : aucune opération ne sera effacée.')
    for (let i=0;i<batch.length;i++) {
      if (response.results[i].idempotency_key !== batch[i].id) throw new Error('Références de synchronisation incohérentes.')
      if (!['accepted','conflict'].includes(response.results[i].state)) throw new Error('État de synchronisation inconnu.')
      if (response.results[i].state === 'accepted' && !response.results[i].sale) throw new Error('Facture serveur manquante.')
    }
    await applySyncResult(userId, response.results)
    for (const x of response.results) {
      if (x.state === 'accepted' && x.sale) accepted.push(x.sale)
      if (x.state === 'conflict') conflicts++
    }
  }
  return {accepted, conflicts, pending: (await listOperations(userId)).filter(x => x.status === 'pending').length}
}

export function syncLocalSales(userId: number): Promise<SyncOutcome> {
  const current = activeSync.get(userId)
  if (current) return current
  const promise = syncImpl(userId).finally(() => { activeSync.delete(userId) })
  activeSync.set(userId, promise)
  return promise
}

/** Keep an audit entry; never erase the history of a rejected cash receipt silently. */
export async function resolveConflict(userId: number, id: string): Promise<void> {
  const db = await openDb()
  return new Promise((resolve,reject) => {
    const tx = db.transaction('outbox','readwrite')
    const store = tx.objectStore('outbox')
    const req = store.get(id)
    req.onsuccess = () => {
      const op = req.result as LocalOperation | undefined
      if (!op || op.userId !== userId || op.status !== 'conflict') {
        tx.abort(); return
      }
      store.put({...op,status:'resolved'})
    }
    tx.oncomplete = () => {db.close();resolve()}
    tx.onabort = () => {db.close();reject(new Error('Conflit introuvable ou déjà traité.'))}
    tx.onerror = () => {db.close();reject(tx.error)}
  })
}
