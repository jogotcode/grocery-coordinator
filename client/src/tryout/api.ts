/** Stands in for `../api.ts` in the try-out build: the same routes, answered on this device. */
import { isNoSection, NO_SECTION_TAKEN } from '../../../shared/noSection.js'
import { cleanName } from '../../../shared/names.js'
import {
  ADDITIONS_LIMIT, BAD_CODE_MESSAGE, BAD_PHOTO_MESSAGE, ITEM_GONE_MESSAGE, ITEM_NAME, MAX_PHOTO_BYTES, MAX_RECIPES,
  NOT_FOUND_MESSAGE, RECIPE_CHANGED_MESSAGE, RECIPE_REMOVED_MESSAGE, RECIPES_FULL_MESSAGE, SECTION_NAME,
} from '../../../shared/rules.js'
import { PURCHASES_SHOWN, unitCents } from '../../../shared/shops.js'
import type {
  Addition, Item, ItemPurchases, ListData, Me, NewItem, Purchase, Recipe, Section, Shop, ShopLine,
} from '../../../shared/types.js'
import {
  remember, reset, result, transact,
  type StoredAddition, type StoredBatch, type StoredItem, type StoredPhoto, type StoredPurchase, type StoredReceiptName,
  type StoredRecipe, type StoredRecipePhoto, type StoredSection, type StoredShop,
} from './db.js'
import {
  ApiError, checkBatch, checkContent, checkDelta, checkName, checkQuantity, checkRequestId, checkShop, clampQuantity,
} from './rules.js'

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

async function readShop(tx: IDBTransaction, id: string): Promise<Shop> {
  const row: StoredShop | undefined = /^\d+$/.test(id)
    ? await result(tx.objectStore('shops').get(Number(id)))
    : undefined
  if (!row) throw notFound()
  const shown = async (line: Omit<ShopLine, 'photoUrl'>): Promise<ShopLine> => {
    const item: StoredItem | undefined = await result(tx.objectStore('items').get(Number(line.itemId)))
    return item
      ? { ...line, photoUrl: (await toItem(tx, item)).photoUrl }
      : { ...line, itemId: null, photoUrl: null }
  }
  const lines = async (all: StoredShop['got']) => {
    const read: ShopLine[] = []
    for (const line of all) read.push(await shown(line))
    return read
  }
  // There is only the one person, so every shop is theirs.
  return {
    id, byName: 'You', mine: true, store: row.store, boughtOn: row.boughtOn,
    got: await lines(row.got), needed: await lines(row.needed),
  }
}

/** As the server's `finishShop`. */
async function finishShop(tx: IDBTransaction, body: unknown): Promise<Shop> {
  const shop = checkShop(body)
  const shops = tx.objectStore('shops')
  const before = (await result<StoredShop[]>(shops.getAll())).find((one) => one.requestId === shop.requestId)
  if (before) return readShop(tx, String(before.id))

  const items = tx.objectStore('items')
  const known = await result<StoredItem[]>(items.getAll())
  const names = new Map(known.map((item) => [String(item.id), item.name]))
  if (shop.lines.some((line) => !names.has(line.itemId))) {
    throw new ApiError(ITEM_GONE_MESSAGE, 'item_gone', 404)
  }
  /** One entry per item, in the order of the receipt. */
  const totals = new Map<string, { bought: number; cents: number }>()
  const count = (id: string, line: { bought: number; cents: number }) => {
    const total = totals.get(id) ?? { bought: 0, cents: 0 }
    totals.set(id, { bought: total.bought + line.bought, cents: total.cents + line.cents })
  }
  for (const line of shop.lines) count(line.itemId, line)
  const idOf = new Map<string, string>()
  for (const item of known) {
    if (!idOf.has(cleanName(item.name))) idOf.set(cleanName(item.name), String(item.id))
  }
  const fresh = new Map<string, NewItem>()
  for (const { name } of shop.added) {
    const key = cleanName(name)
    if (!idOf.has(key) && !fresh.has(key)) fresh.set(key, { name, quantity: 0, sectionId: null })
  }
  for (const row of await addItems(tx, [...fresh.values()])) {
    idOf.set(cleanName(row.name), String(row.id))
    names.set(String(row.id), row.name)
  }
  for (const added of shop.added) count(idOf.get(cleanName(added.name))!, added)

  for (const [id, total] of totals) {
    const row = await findItem(tx, id)
    row.quantity = clampQuantity(row.quantity - total.bought)
    await result(items.put(row))
  }
  const kept: StoredShop = {
    requestId: shop.requestId,
    store: shop.store,
    boughtOn: shop.boughtOn,
    got: [...totals].map(([id, total]) =>
      ({ itemId: id, name: names.get(id)!, quantity: total.bought, bought: total.bought })),
    needed: (await result<StoredItem[]>(items.getAll())).filter((item) => item.quantity > 0).map((item) => ({
      itemId: String(item.id), name: item.name, quantity: item.quantity,
      bought: totals.get(String(item.id))?.bought ?? 0,
    })),
  }
  const shopId = Number(await result(shops.add(kept)))
  for (const [id, total] of totals) {
    tx.objectStore('purchases').add({
      shopId, itemId: Number(id), quantity: total.bought, cents: total.cents,
      store: shop.store, boughtOn: shop.boughtOn,
    } satisfies StoredPurchase)
  }
  // In receipt order, so the latest choice wins, and any choice over a match that was only taken off.
  const learned: { receiptText?: string; itemId: string | null }[] = [
    ...shop.rejected.map((text) => ({ receiptText: text, itemId: null })),
    ...shop.lines,
    ...shop.added.map((added) => ({ ...added, itemId: idOf.get(cleanName(added.name))! })),
  ]
  for (const line of learned) {
    if (!line.receiptText) continue
    await result(tx.objectStore('receiptNames')
      .put({ text: line.receiptText, itemId: line.itemId } satisfies StoredReceiptName))
  }
  return readShop(tx, String(shopId))
}

async function itemPurchases(tx: IDBTransaction, id: string): Promise<ItemPurchases> {
  const item = await findItem(tx, id)
  const rows = (await result<StoredPurchase[]>(tx.objectStore('purchases').getAll()))
    .filter((row) => row.itemId === item.id)
  // Newest first: by the day of the shop, then by when it was entered.
  rows.sort((a, b) => b.boughtOn.localeCompare(a.boughtOn) || b.shopId - a.shopId)
  const all: Purchase[] = rows.map((row) => ({
    id: String(row.id), store: row.store, boughtOn: row.boughtOn, quantity: row.quantity,
    unitCents: unitCents(row.cents, row.quantity),
  }))
  // A tie goes to the newer one, which comes first. One that came free is not a price to compare with.
  const best = all.filter((one) => one.unitCents > 0).reduce<Purchase | null>((low, one) => (low && low.unitCents <= one.unitCents ? low : one), null)
  return { best, last: all[0] ?? null, purchases: all.slice(0, PURCHASES_SHOWN) }
}

async function forget(tx: IDBTransaction, itemId: number) {
  const purchases = tx.objectStore('purchases')
  for (const row of await result<StoredPurchase[]>(purchases.getAll())) {
    if (row.itemId === itemId) purchases.delete(row.id!)
  }
  const receiptNames = tx.objectStore('receiptNames')
  for (const row of await result<StoredReceiptName[]>(receiptNames.getAll())) {
    if (row.itemId === String(itemId)) receiptNames.delete(row.text)
  }
}

const removed = () => new ApiError(RECIPE_REMOVED_MESSAGE, 'removed', 404)

async function toRecipe(tx: IDBTransaction, row: StoredRecipe): Promise<Recipe> {
  const photo: StoredRecipePhoto | undefined = await result(tx.objectStore('recipePhotos').get(row.id!))
  const { id, name, ingredients, steps, version } = row
  return { id: String(id), name, photoUrl: photo?.url ?? null, ingredients, steps, version }
}

async function storedRecipe(tx: IDBTransaction, id: string): Promise<StoredRecipe | undefined> {
  return /^\d+$/.test(id) ? result(tx.objectStore('recipes').get(Number(id))) : undefined
}

async function findRecipe(tx: IDBTransaction, id: string): Promise<StoredRecipe> {
  const row = await storedRecipe(tx, id)
  if (!row || row.removed) throw notFound()
  return row
}

async function listRecipes(tx: IDBTransaction): Promise<{ recipes: Recipe[] }> {
  const rows: StoredRecipe[] = await result(tx.objectStore('recipes').getAll())
  const recipes: Recipe[] = []
  for (const row of rows) if (!row.removed) recipes.push(await toRecipe(tx, row))
  return { recipes: recipes.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())) }
}

/** As the server's `POST /recipes`. */
async function createRecipe(tx: IDBTransaction, body: Body): Promise<Recipe> {
  const requestId = checkRequestId(body.requestId)
  const content = checkContent(body)
  const recipes = tx.objectStore('recipes')
  const rows: StoredRecipe[] = await result(recipes.getAll())
  const before = rows.find((one) => one.requestId === requestId)
  if (before) {
    if (before.removed) throw removed()
    return toRecipe(tx, before)
  }
  if (rows.filter((one) => !one.removed).length >= MAX_RECIPES) {
    throw new ApiError(RECIPES_FULL_MESSAGE, 'recipes_full', 409)
  }
  const row: StoredRecipe = { requestId, ...content, version: 1, removed: false }
  row.id = Number(await result(recipes.add(row)))
  return toRecipe(tx, row)
}

/** As the server's `PUT /recipes/:id`. */
async function changeRecipe(tx: IDBTransaction, id: string, body: Body): Promise<Recipe> {
  const content = checkContent(body)
  const row = await storedRecipe(tx, id)
  if (!row || row.removed) throw removed()
  if (row.version !== body.version) {
    const saved = row.version === (body.version as number) + 1 && JSON.stringify(content) ===
      JSON.stringify({ name: row.name, ingredients: row.ingredients, steps: row.steps })
    if (!saved) throw new ApiError(RECIPE_CHANGED_MESSAGE, 'changed', 409)
    return toRecipe(tx, row)
  }
  const next: StoredRecipe = { ...row, ...content, version: row.version + 1 }
  await result(tx.objectStore('recipes').put(next))
  return toRecipe(tx, next)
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
  const url = route === 'PUT /items/:id/photo' || route === 'PUT /recipes/:id/photo' ? await readPhoto(body) : ''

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
        const names = await result<StoredReceiptName[]>(tx.objectStore('receiptNames').getAll())
        const data: ListData = {
          sections: await sections(tx), items: [], news: null,
          receiptNames: Object.fromEntries(names.map((row) => [row.text, row.itemId])),
        }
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
      // The one address of this shape that is read: every name, with where it was.
      case 'GET /additions/:id': {
        if (id !== 'all') throw notFound()
        const rows: StoredAddition[] = await result(tx.objectStore('additions').getAll())
        return { additions: rows.map(({ name, sectionId }) => ({ name, sectionId })) }
      }
      case 'GET /recipes':
        return listRecipes(tx)
      case 'POST /recipes':
        return createRecipe(tx, sent)
      case 'PUT /recipes/:id':
        return changeRecipe(tx, id!, sent)
      case 'DELETE /recipes/:id': {
        const row = await findRecipe(tx, id!)
        await result(tx.objectStore('recipes')
          .put({ ...row, name: '', ingredients: [], steps: [], removed: true } satisfies StoredRecipe))
        tx.objectStore('recipePhotos').delete(row.id!)
        return undefined
      }
      case 'PUT /recipes/:id/photo': {
        const row = await findRecipe(tx, id!)
        const photos = tx.objectStore('recipePhotos')
        const old: StoredRecipePhoto | undefined = await result(photos.get(row.id!))
        await result(photos.put({ recipeId: row.id!, version: (old?.version ?? 0) + 1, url } satisfies StoredRecipePhoto))
        return toRecipe(tx, row)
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
        await forget(tx, row.id!)
        return undefined
      }
      case 'PUT /items/:id/photo': {
        const row = await findItem(tx, id!)
        row.photoVersion = (row.photoVersion ?? 0) + 1
        await result(tx.objectStore('photos').put({ itemId: row.id!, version: row.photoVersion, url }))
        return save(tx, row)
      }
      case 'POST /shops':
        return finishShop(tx, body)
      case 'GET /shops/:id':
        return readShop(tx, id!)
      // Nobody else's shop is ever news here; only the address is checked.
      case 'POST /shops/:id/seen':
        await readShop(tx, id!)
        return undefined
      case 'GET /items/:id/purchases':
        return itemPurchases(tx, id!)
      default:
        throw notFound()
    }
  })
}

export async function api<T>(method: string, path: string, body?: unknown | Blob): Promise<T> {
  return await answer(method, path, body) as T
}
