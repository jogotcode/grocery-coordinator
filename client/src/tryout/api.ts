/** Stands in for `../api.ts` in the try-out build: the same routes, answered on this device. */
import { isNoSection, NO_SECTION_TAKEN } from '../../../shared/noSection.js'
import { cleanName } from '../../../shared/names.js'
import {
  ADDITIONS_LIMIT, BAD_CODE_MESSAGE, BAD_PHOTO_MESSAGE, ITEM_NAME, MAX_PHOTO_BYTES, NOT_FOUND_MESSAGE, SECTION_NAME,
} from '../../../shared/rules.js'
import type { Addition, Item, ListData, Me, NewItem, Section } from '../../../shared/types.js'
import {
  remember, reset, result, transact,
  type StoredAddition, type StoredBatch, type StoredItem, type StoredPhoto, type StoredSection,
} from './db.js'
import { ApiError, checkBatch, checkDelta, checkName, checkQuantity, clampQuantity } from './rules.js'

export { ApiError }

/** Nobody signs in here, so nobody is ever signed out. */
export function onSignedOut(_listener: () => void) {}

const notFound = () => new ApiError(NOT_FOUND_MESSAGE, 'not_found', 404)

type Body = Record<string, unknown>

/** Photos already read, by item and version: the list is asked for every few seconds. */
const photos = new Map<string, string>()

async function toItem(tx: IDBTransaction, row: StoredItem): Promise<Item> {
  let photoUrl: string | null = null
  if (row.photoVersion !== null) {
    const key = `${row.id}:${row.photoVersion}`
    photoUrl = photos.get(key) ?? null
    if (photoUrl === null) {
      const photo: StoredPhoto = await result(tx.objectStore('photos').get(row.id!))
      photos.set(key, photoUrl = photo.url)
    }
  }
  return { id: String(row.id), name: row.name, quantity: row.quantity, sectionId: row.sectionId, photoUrl }
}

async function findItem(tx: IDBTransaction, id: string): Promise<StoredItem> {
  const row: StoredItem | undefined = /^\d+$/.test(id)
    ? await result(tx.objectStore('items').get(Number(id)))
    : undefined
  if (!row) throw notFound()
  return row
}

async function sections(tx: IDBTransaction): Promise<Section[]> {
  const rows: StoredSection[] = await result(tx.objectStore('sections').getAll())
  return rows.map((row) => ({ id: String(row.id), name: row.name }))
}

async function checkSection(tx: IDBTransaction, id: unknown): Promise<string | null> {
  if (id === null) return null
  if (!(await sections(tx)).some((one) => one.id === id)) throw notFound()
  return id as string
}

async function save(tx: IDBTransaction, row: StoredItem): Promise<Item> {
  await result(tx.objectStore('items').put(row))
  return toItem(tx, row)
}

/** As the server's `addItems`: a name already there raises the oldest item of it, and each is counted. */
async function addItems(tx: IDBTransaction, entries: NewItem[]): Promise<StoredItem[]> {
  const items = tx.objectStore('items')
  const byName = new Map<string, StoredItem>()
  for (const row of await result<StoredItem[]>(items.getAll())) {
    if (!byName.has(cleanName(row.name))) byName.set(cleanName(row.name), row)
  }
  const added: StoredItem[] = []
  for (const [place, entry] of entries.entries()) {
    const key = cleanName(entry.name)
    let row = byName.get(key)
    if (row) {
      row.quantity = clampQuantity(row.quantity + entry.quantity)
      await result(items.put(row))
    } else {
      row = { ...entry, photoVersion: null }
      row.id = Number(await result(items.add(row)))
      byName.set(key, row)
    }
    await remember(tx, entry.name, row.sectionId, Date.now() + place / 1000)
    added.push(row)
  }
  return added
}

async function addBatch(tx: IDBTransaction, body: unknown): Promise<{ items: (Item | null)[] }> {
  const { requestId, items } = checkBatch(body)
  const batches = tx.objectStore('batches')
  const done: StoredBatch | undefined = await result(batches.get(requestId))
  let ids = done?.itemIds
  if (!ids) {
    for (const item of items) await checkSection(tx, item.sectionId)
    ids = (await addItems(tx, items)).map((row) => String(row.id))
    await result(batches.add({ requestId, itemIds: ids } satisfies StoredBatch))
  }
  const answer: (Item | null)[] = []
  for (const id of ids) {
    const row: StoredItem | undefined = await result(tx.objectStore('items').get(Number(id)))
    answer.push(row ? await toItem(tx, row) : null)
  }
  return { items: answer }
}

async function additions(tx: IDBTransaction): Promise<{ additions: Addition[] }> {
  const rows: StoredAddition[] = await result(tx.objectStore('additions').getAll())
  rows.sort((a, b) => b.count - a.count || b.last - a.last || a.key.localeCompare(b.key))
  const known = new Set((await sections(tx)).map((one) => one.id))
  const items: StoredItem[] = await result(tx.objectStore('items').getAll())
  const best: Addition[] = []
  for (const row of rows.slice(0, ADDITIONS_LIMIT)) {
    const item = items.find((one) => one.photoVersion !== null && cleanName(one.name) === row.key)
    best.push({
      name: row.name,
      sectionId: row.sectionId !== null && known.has(row.sectionId) ? row.sectionId : null,
      photoUrl: item ? (await toItem(tx, item)).photoUrl : null,
    })
  }
  return { additions: best }
}

/** The photo as a `data:` address, which an <img> can show and which stays good after a reload. */
function readPhoto(photo: unknown): Promise<string> {
  if (!(photo instanceof Blob) || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) {
    throw new ApiError(BAD_PHOTO_MESSAGE, 'bad_photo', 400)
  }
  if (photo.size > MAX_PHOTO_BYTES) throw new ApiError('That file is too large.', 'too_large', 413)
  return new Promise((done, fail) => {
    const reader = new FileReader()
    reader.onload = () => done(reader.result as string)
    reader.onerror = () => fail(new ApiError(BAD_PHOTO_MESSAGE, 'bad_photo', 400))
    reader.readAsDataURL(photo)
  })
}

async function me(tx: IDBTransaction): Promise<Me> {
  const joinedAt: string = await result(tx.objectStore('meta').get('since'))
  return {
    user: { id: 'you', name: 'You', email: '' },
    household: {
      id: 'home',
      name: 'Our home',
      code: '',
      members: [{ id: 'you', name: 'You', joinedAt, isFounder: true }],
    },
  }
}

async function answer(method: string, path: string, body: unknown): Promise<unknown> {
  const [, first, id, action] = path.split('/')
  const route = `${method} /${first}${id === undefined ? '' : '/:id'}${action === undefined ? '' : `/${action}`}`
  const sent = (body ?? {}) as Body

  // Read before the transaction, which would close while the file is being read.
  const url = route === 'PUT /items/:id/photo' ? await readPhoto(body) : ''

  return transact(async (tx) => {
    const items = tx.objectStore('items')
    switch (route) {
      case 'GET /me':
        return me(tx)
      case 'GET /invites/:id':
        throw new ApiError(BAD_CODE_MESSAGE, 'bad_code', 404)
      case 'POST /tryout/:id':
        return reset(tx)
      case 'GET /list': {
        const rows: StoredItem[] = await result(items.getAll())
        const data: ListData = { sections: await sections(tx), items: [], news: null, receiptNames: {} }
        for (const row of rows) data.items.push(await toItem(tx, row))
        return data
      }
      case 'POST /sections': {
        const name = checkName(sent.name, SECTION_NAME.label, SECTION_NAME.max)
        if (isNoSection(name)) throw new ApiError(NO_SECTION_TAKEN, 'invalid', 400)
        const existing = (await sections(tx)).find((one) => one.name.toLowerCase() === name.toLowerCase())
        if (existing) return existing
        return { id: String(await result(tx.objectStore('sections').add({ name }))), name }
      }
      case 'POST /items': {
        const entry: NewItem = {
          name: checkName(sent.name, ITEM_NAME.label, ITEM_NAME.max),
          quantity: checkQuantity(sent.quantity),
          sectionId: await checkSection(tx, sent.sectionId),
        }
        return toItem(tx, (await addItems(tx, [entry]))[0]!)
      }
      // The one address of this shape that a POST has.
      case 'POST /items/:id':
        if (id !== 'batch') throw notFound()
        return addBatch(tx, body)
      case 'GET /additions':
        return additions(tx)
      case 'PATCH /items/:id': {
        const name = sent.name === undefined ? undefined : checkName(sent.name, ITEM_NAME.label, ITEM_NAME.max)
        const sectionId = sent.sectionId === undefined ? undefined : await checkSection(tx, sent.sectionId)
        const row = await findItem(tx, id!)
        if (name !== undefined) row.name = name
        if (sectionId !== undefined) row.sectionId = sectionId
        return save(tx, row)
      }
      case 'POST /items/:id/adjust': {
        const delta = checkDelta(sent.delta)
        const row = await findItem(tx, id!)
        row.quantity = clampQuantity(row.quantity + delta)
        return save(tx, row)
      }
      case 'DELETE /items/:id': {
        const row = await findItem(tx, id!)
        items.delete(row.id!)
        tx.objectStore('photos').delete(row.id!)
        return undefined
      }
      case 'PUT /items/:id/photo': {
        const row = await findItem(tx, id!)
        row.photoVersion = (row.photoVersion ?? 0) + 1
        await result(tx.objectStore('photos').put({ itemId: row.id!, version: row.photoVersion, url }))
        return save(tx, row)
      }
      default:
        throw notFound()
    }
  })
}

export async function api<T>(method: string, path: string, body?: unknown | Blob): Promise<T> {
  return await answer(method, path, body) as T
}
