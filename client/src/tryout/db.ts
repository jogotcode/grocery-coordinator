/** The try-out's data, in IndexedDB on this device. Photos are apart, so a list read stays small. */
import { cleanName, tidyName } from '../../../shared/names.js'
import type { Ingredient, ShopLine } from '../../../shared/types.js'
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
/** What has been added, by cleaned name; `last` orders those with the same count. */
export interface StoredAddition { key: string; name: string; sectionId: string | null; count: number; last: number }
export interface StoredBatch { requestId: string; itemIds: string[] }
/** A finished shop as it was; a line keeps its item's id, and the picture is looked up on reading. */
export interface StoredShop {
  id?: number
  requestId: string
  store: string
  boughtOn: string
  got: Omit<ShopLine, 'photoUrl'>[]
  needed: Omit<ShopLine, 'photoUrl'>[]
}
export interface StoredPurchase {
  id?: number
  shopId: number
  itemId: number
  quantity: number
  /** For all of `quantity` together. */
  cents: number
  store: string
  boughtOn: string
}
/** A removed one stays, empty, so that the request that made it does not make it anew. */
export interface StoredRecipe {
  id?: number
  requestId: string
  name: string
  ingredients: Ingredient[]
  steps: string[]
  version: number
  removed: boolean
}
export interface StoredRecipePhoto { recipeId: number; version: number; url: string }
/** How a receipt line was matched by hand; null for a match that was taken off. */
export interface StoredReceiptName { text: string; itemId: string | null }

const SAMPLE: [string, [string, number][]][] = [
  ['Fruit', [['Bananas', 6], ['Avocados', 3], ['Lemons', 4]]],
  ['Cleaning', [['Surface cleaner', 1], ['Trash bags', 2], ['Paper towels', 2]]],
  ['Dairy', [['Milk', 2], ['Eggs', 1], ['Butter', 1]]],
]

const SAMPLE_RECIPE: StoredRecipe = {
  requestId: 'sample',
  name: 'Banana pancakes',
  ingredients: [
    { name: 'Bananas', amount: '2' }, { name: 'Eggs', amount: '2' }, { name: 'Milk', amount: '1 cup' },
    { name: 'Flour', amount: '1 cup' }, { name: 'Butter', amount: '1 tbsp' },
  ],
  steps: [
    'Mash the bananas in a bowl, then beat in the eggs and milk.',
    'Stir in the flour until there are no dry patches.',
    'Melt a little butter in a pan over medium heat.',
    'Pour in small rounds and cook for about 2 minutes on each side.',
  ],
  version: 1,
  removed: false,
}

const STORES = [
  'sections', 'items', 'photos', 'meta', 'additions', 'batches', 'shops', 'purchases', 'receiptNames',
  'recipes', 'recipePhotos',
]

const unavailable = () => new ApiError(
  'This browser will not let the try-out save your list. A private window can do this, so try a normal one.',
  'no_storage', 0,
)
const inTheWay = () => new ApiError('Close the other tabs of the try-out, then reload this one.', 'blocked', 0)
const outOfDate = () => new ApiError('This page is out of date. Reload this page.', 'outdated', 0)
// A refusal and not a silence: nothing of the transaction was kept.
const notSaved = () => new ApiError('Could not save. This phone may be out of space.', 'storage', 400)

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

/** Counts one addition of a name. */
export async function remember(tx: IDBTransaction, name: string, sectionId: string | null, last: number) {
  const additions = tx.objectStore('additions')
  const key = cleanName(name)
  const old: StoredAddition | undefined = await result(additions.get(key))
  await result(additions.put({
    key, name: tidyName(name), sectionId, count: (old?.count ?? 0) + 1, last,
  } satisfies StoredAddition))
}

/**
 * Writes the sample list if there never was one, and counts once each item that was there before
 * there was a history. Such an item's `last` is its id: older than any time, and in its order.
 */
export async function prepare(tx: IDBTransaction) {
  const meta = tx.objectStore('meta')
  if ((await result(meta.get('since'))) === undefined) await seed(tx)
  // Once, also for a list from before there were recipes; removed, it stays removed.
  if ((await result(meta.get('sampleRecipe'))) === undefined) {
    tx.objectStore('recipes').add({ ...SAMPLE_RECIPE })
    meta.put(true, 'sampleRecipe')
  }
  if ((await result(meta.get('history'))) !== undefined) return
  const rows: StoredItem[] = await result(tx.objectStore('items').getAll())
  for (const row of rows) await remember(tx, row.name, row.sectionId, row.id!)
  meta.put(true, 'history')
}

/** Empties everything. Ids are not used again, so a tab left on an old item finds it gone. */
export async function reset(tx: IDBTransaction) {
  for (const name of STORES) tx.objectStore(name).clear()
  await prepare(tx)
}

let opened: Promise<IDBDatabase> | null = null
/** An old tab holds the database, and the one request to open it is still waiting. */
let blocked = false

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((done, fail) => {
    // The name is specific: every GitHub Pages site of one owner shares these.
    const request = indexedDB.open('grocery-coordinator-tryout', 4)
    request.onupgradeneeded = (event) => {
      const db = request.result
      if (event.oldVersion < 1) {
        db.createObjectStore('sections', { keyPath: 'id', autoIncrement: true })
        db.createObjectStore('items', { keyPath: 'id', autoIncrement: true })
        db.createObjectStore('photos', { keyPath: 'itemId' })
        db.createObjectStore('meta')
      }
      if (event.oldVersion < 2) {
        db.createObjectStore('additions', { keyPath: 'key' })
        db.createObjectStore('batches', { keyPath: 'requestId' })
      }
      if (event.oldVersion < 3) {
        db.createObjectStore('shops', { keyPath: 'id', autoIncrement: true })
        db.createObjectStore('purchases', { keyPath: 'id', autoIncrement: true })
        db.createObjectStore('receiptNames', { keyPath: 'text' })
      }
      db.createObjectStore('recipes', { keyPath: 'id', autoIncrement: true })
      db.createObjectStore('recipePhotos', { keyPath: 'recipeId' })
    }
    // A tab still on the version before holds the database until it is closed. A second request
    // would only queue behind this one and never be heard of, so this one answers until then.
    request.onblocked = () => {
      blocked = true
      fail(inTheWay())
    }
    request.onsuccess = () => {
      if (blocked) {
        blocked = false
        opened = Promise.resolve(request.result)
      }
      // A phone can drop the connection of a page left in the background.
      request.result.onclose = () => { opened = null }
      // Makes way for the next version, opened in another tab.
      request.result.onversionchange = () => {
        request.result.close()
        opened = null
      }
      done(request.result)
    }
    // Another tab, or a newer copy of this page, has saved in a newer form.
    request.onerror = () => {
      blocked = false
      fail(request.error?.name === 'VersionError' ? outOfDate() : request.error)
    }
  }).catch((err) => {
    if (!blocked) opened = null
    throw err instanceof ApiError ? err : unavailable()
  })
  return opened
}

/**
 * Runs `work` in one read-write transaction over everything, so two tabs or two quick taps take
 * turns. `prepare` comes first. Nothing is kept if `work` throws.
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
    await prepare(tx)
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
