/** Stands in for `../api.ts` in the try-out build: the same routes, answered on this device. */
import { isNoSection, NO_SECTION_TAKEN } from '../../../shared/noSection.js'
import {
  BAD_CODE_MESSAGE, BAD_PHOTO_MESSAGE, ITEM_NAME, MAX_PHOTO_BYTES, NOT_FOUND_MESSAGE, SECTION_NAME,
} from '../../../shared/rules.js'
import type { Item, ListData, Me, Section } from '../../../shared/types.js'
import { reset, result, transact, type StoredItem, type StoredPhoto, type StoredSection } from './db.js'
import { ApiError, checkDelta, checkName, checkQuantity, clampQuantity } from './rules.js'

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
        const row: StoredItem = {
          name: checkName(sent.name, ITEM_NAME.label, ITEM_NAME.max),
          quantity: checkQuantity(sent.quantity),
          sectionId: await checkSection(tx, sent.sectionId),
          photoVersion: null,
        }
        row.id = Number(await result(items.add(row)))
        return toItem(tx, row)
      }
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
