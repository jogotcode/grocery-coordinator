/** The try-out's data, in IndexedDB on this device. Photos are apart, so a list read stays small. */
import { ApiError } from './rules.js'

export interface StoredSection { id?: number; name: string }
export interface StoredItem {
  id?: number
  name: string
  quantity: number
  sectionId: string | null
  photoVersion: number | null
}
export interface StoredPhoto { itemId: number; version: number; url: string }

const SAMPLE: [string, [string, number][]][] = [
  ['Fruit', [['Bananas', 6], ['Avocados', 3], ['Lemons', 4]]],
  ['Cleaning', [['Surface cleaner', 1], ['Trash bags', 2], ['Paper towels', 2]]],
  ['Dairy', [['Milk', 2], ['Eggs', 1], ['Butter', 1]]],
]

const STORES = ['sections', 'items', 'photos', 'meta']

const unavailable = () => new ApiError(
  'This browser will not let the try-out save your list. A private window can do this, so try a normal one.',
  'no_storage', 0,
)
const notSaved = () => new ApiError('Could not save. This phone may be out of space.', 'storage', 0)

/** A request's result. Only for use inside a transaction, which stays open while these are awaited. */
export function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((done, fail) => {
    request.onsuccess = () => done(request.result)
    request.onerror = () => fail(request.error)
  })
}

export async function seed(tx: IDBTransaction) {
  for (const [section, items] of SAMPLE) {
    const sectionId = String(await result(tx.objectStore('sections').add({ name: section })))
    for (const [name, quantity] of items) {
      tx.objectStore('items').add({ name, quantity, sectionId, photoVersion: null } satisfies StoredItem)
    }
  }
  tx.objectStore('meta').put(new Date().toISOString(), 'since')
}

/** Empties everything. Ids are not used again, so a tab left on an old item finds it gone. */
export async function reset(tx: IDBTransaction) {
  for (const name of STORES) tx.objectStore(name).clear()
  await seed(tx)
}

let opened: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((done, fail) => {
    // The name is specific: every GitHub Pages site of one owner shares these.
    const request = indexedDB.open('grocery-coordinator-tryout', 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('sections', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('items', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('photos', { keyPath: 'itemId' })
      db.createObjectStore('meta')
    }
    request.onsuccess = () => {
      // A phone can drop the connection of a page left in the background.
      request.result.onclose = () => { opened = null }
      done(request.result)
    }
    request.onerror = () => fail(request.error)
  }).catch(() => {
    opened = null
    throw unavailable()
  })
  return opened
}

/**
 * Runs `work` in one read-write transaction over everything, so two tabs or two quick taps take
 * turns. The sample list is written first if it never was. Nothing is kept if `work` throws.
 */
export async function transact<T>(work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
  let db = await open()
  let tx: IDBTransaction
  try {
    tx = db.transaction(STORES, 'readwrite')
  } catch {
    // The connection was closed without saying so.
    opened = null
    db = await open()
    tx = db.transaction(STORES, 'readwrite')
  }
  const finished = new Promise<void>((done, fail) => {
    tx.oncomplete = () => done()
    tx.onabort = () => fail(notSaved())
  })
  try {
    if ((await result(tx.objectStore('meta').get('since'))) === undefined) await seed(tx)
    const value = await work(tx)
    await finished
    return value
  } catch (err) {
    finished.catch(() => {})
    try {
      tx.abort()
    } catch {
      // Already over.
    }
    throw err instanceof ApiError ? err : notSaved()
  }
}
