import type { FastifyInstance } from 'fastify'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  BOUGHT_MESSAGE, ITEM_GONE_MESSAGE, ITEM_NAME, MAX_CENTS, MAX_QUANTITY, MAX_RECEIPT_TEXT, MAX_SHOP_LINES,
  PRICE_MESSAGE, RECEIPT_TEXT_MESSAGE, SHOP_DATE_MESSAGE, SHOP_LINES_MESSAGE, STORE_NAME,
} from '../shared/rules.js'
import { PURCHASES_SHOWN, shopDateProblem, unitCents } from '../shared/shops.js'
import { cleanName } from '../shared/names.js'
import { cleanReceiptText } from '../shared/receipt.js'
import type { ItemPurchases, ListData, NewItem, Purchase, Shop, ShopLine, ShopNews } from '../shared/types.js'
import { addItems } from './additions.js'
import { guards } from './auth.js'
import type { Db } from './db.js'
import { AppError, checkId, nameSchema, noHousehold, notFound, parse } from './errors.js'

const bought = z.int(BOUGHT_MESSAGE).min(1, BOUGHT_MESSAGE).max(MAX_QUANTITY, BOUGHT_MESSAGE)
const cents = z.int(PRICE_MESSAGE).min(0, PRICE_MESSAGE).max(MAX_CENTS, PRICE_MESSAGE)
// Kept in the form the matcher looks a receipt line up in.
const receiptText = z.string(RECEIPT_TEXT_MESSAGE).transform(cleanReceiptText)
  .pipe(z.string().max(MAX_RECEIPT_TEXT, RECEIPT_TEXT_MESSAGE))
const lineList = <T extends z.ZodType>(line: T) =>
  z.array(line, SHOP_LINES_MESSAGE).max(MAX_SHOP_LINES, SHOP_LINES_MESSAGE)

const shopBody = z.object({
  requestId: z.guid('That request could not be read.'),
  store: nameSchema(STORE_NAME.label, STORE_NAME.max),
  boughtOn: z.string(SHOP_DATE_MESSAGE).superRefine((value, context) => {
    const problem = shopDateProblem(value)
    if (problem) context.addIssue({ code: 'custom', message: problem })
  }),
  lines: lineList(z.object({
    itemId: z.string(ITEM_GONE_MESSAGE), bought, cents, receiptText: receiptText.optional(),
  }, SHOP_LINES_MESSAGE)),
  added: lineList(z.object({
    name: nameSchema(ITEM_NAME.label, ITEM_NAME.max), bought, cents, receiptText: receiptText.optional(),
  }, SHOP_LINES_MESSAGE)),
  // Texts whose match was wrong.
  rejected: lineList(receiptText).default([]),
}, 'Check the receipt and try again.').refine(
  (body) => {
    const count = body.lines.length + body.added.length
    return count >= 1 && count <= MAX_SHOP_LINES
  },
  SHOP_LINES_MESSAGE,
)

type ShopBody = z.infer<typeof shopBody>

/** A shop's line as it is kept. The picture is looked up when the shop is read. */
interface KeptLine { itemId: string; name: string; quantity: number; bought: number }

async function readShop(db: Db, householdId: string, userId: string, shopId: string): Promise<Shop> {
  const [row] = await db.query<{
    by_name: string; mine: boolean; store: string; bought_on: string; got: KeptLine[]; needed: KeptLine[]
  }>(
    `SELECT by_name, user_id = $3 AS mine, store, bought_on::text AS bought_on, got, needed
     FROM shops WHERE id = $1 AND household_id = $2`,
    [shopId, householdId, userId],
  )
  if (!row) throw notFound()
  const items = await db.query<{ id: string; version: number | null }>(
    `SELECT i.id, p.version FROM items i LEFT JOIN item_photos p ON p.item_id = i.id
     WHERE i.household_id = $1 AND i.id = ANY($2::uuid[])`,
    [householdId, [...row.got, ...row.needed].map((line) => line.itemId)],
  )
  const versions = new Map(items.map((item) => [item.id, item.version]))
  const shown = (line: KeptLine): ShopLine => {
    const version = versions.get(line.itemId)
    return {
      itemId: version === undefined ? null : line.itemId,
      name: line.name,
      photoUrl: version === undefined || version === null ? null : `/api/items/${line.itemId}/photo?v=${version}`,
      quantity: line.quantity,
      bought: line.bought,
    }
  }
  return {
    id: shopId,
    byName: row.by_name,
    mine: row.mine,
    store: row.store,
    boughtOn: row.bought_on,
    got: row.got.map(shown),
    needed: row.needed.map(shown),
  }
}

/** Records the shop and lowers the quantities, or finds the shop this request already made. */
async function finishShop(tx: Db, householdId: string, userId: string, body: ShopBody) {
  // One shop or addition at a time in a household: a request sent twice finds the first, and one
  // new name is never made into two items. Items can still be changed meanwhile.
  const [household] = await tx.query('SELECT 1 FROM households WHERE id = $1 FOR NO KEY UPDATE', [householdId])
  // Asked again under the lock, which leaving also takes.
  const [shopper] = await tx.query<{ name: string }>(
    'SELECT name FROM users WHERE id = $1 AND household_id = $2',
    [userId, householdId],
  )
  if (!household || !shopper) throw noHousehold()
  const [before] = await tx.query<{ id: string }>(
    'SELECT id FROM shops WHERE household_id = $1 AND request_id = $2',
    [householdId, body.requestId],
  )
  if (before) return { id: before.id, isNew: false }

  const known = await tx.query<{ id: string; name: string }>(
    'SELECT id, name FROM items WHERE household_id = $1 ORDER BY created_at, id',
    [householdId],
  )
  const wanted = new Set(body.lines.map((line) => line.itemId.toLowerCase()))
  const listed = new Set(known.map((item) => item.id))
  const toLock = [...wanted].filter((id) => listed.has(id))
  for (const added of body.added) {
    const match = known.find((item) => cleanName(item.name) === cleanName(added.name))
    if (match) toLock.push(match.id)
  }
  // Always in the order of their ids, so that two writers cannot deadlock.
  const locked = await tx.query<{ id: string; name: string }>(
    'SELECT id, name FROM items WHERE household_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE',
    [householdId, toLock],
  )
  const names = new Map(locked.map((item) => [item.id, item.name]))
  if ([...wanted].some((id) => !names.has(id))) throw new AppError(404, 'item_gone', ITEM_GONE_MESSAGE)

  /** One entry per item, in the order of the receipt. */
  const totals = new Map<string, { bought: number; cents: number }>()
  const count = (id: string, line: { bought: number; cents: number }) => {
    const total = totals.get(id) ?? { bought: 0, cents: 0 }
    totals.set(id, { bought: total.bought + line.bought, cents: total.cents + line.cents })
  }
  for (const line of body.lines) count(line.itemId.toLowerCase(), line)
  const idOf = new Map<string, string>()
  for (const item of known) {
    if (names.has(item.id) && !idOf.has(cleanName(item.name))) idOf.set(cleanName(item.name), item.id)
  }
  // Names the household does not have are added with none needed, and counted in the history.
  const fresh = new Map<string, NewItem>()
  for (const { name } of body.added) {
    const key = cleanName(name)
    if (!idOf.has(key) && !fresh.has(key)) fresh.set(key, { name, quantity: 0, sectionId: null })
  }
  if (fresh.size > 0) {
    const ids = await addItems(tx, householdId, [...fresh.values()])
    for (const [place, [key, entry]] of [...fresh].entries()) {
      idOf.set(key, ids[place]!)
      names.set(ids[place]!, entry.name)
    }
  }
  for (const added of body.added) count(idOf.get(cleanName(added.name))!, added)

  for (const [id, total] of totals) {
    await tx.query(
      'UPDATE items SET quantity = GREATEST(0, quantity - $3::integer) WHERE id = $1 AND household_id = $2',
      [id, householdId, total.bought],
    )
  }

  const got: KeptLine[] = [...totals].map(([id, total]) =>
    ({ itemId: id, name: names.get(id)!, quantity: total.bought, bought: total.bought }))
  const stillNeeded = await tx.query<{ id: string; name: string; quantity: number }>(
    'SELECT id, name, quantity FROM items WHERE household_id = $1 AND quantity > 0 ORDER BY created_at, id',
    [householdId],
  )
  const needed: KeptLine[] = stillNeeded.map((item) =>
    ({ itemId: item.id, name: item.name, quantity: item.quantity, bought: totals.get(item.id)?.bought ?? 0 }))

  const shopId = randomUUID()
  // The clock, read under the household's lock, so a later shop is always a newer one.
  await tx.query(
    `INSERT INTO shops (id, household_id, request_id, user_id, by_name, store, bought_on, got, needed, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::jsonb, $9::jsonb, clock_timestamp())`,
    [shopId, householdId, body.requestId, userId, shopper.name, body.store, body.boughtOn,
      JSON.stringify(got), JSON.stringify(needed)],
  )
  for (const [id, total] of totals) {
    await tx.query(
      'INSERT INTO purchases (shop_id, item_id, quantity, cents) VALUES ($1, $2, $3, $4)',
      [shopId, id, total.bought, total.cents],
    )
  }
  // In receipt order, so the latest choice wins, and any choice over a match that was only taken off.
  const learned: { receiptText?: string | undefined; itemId: string | null }[] = [
    ...body.rejected.map((text) => ({ receiptText: text, itemId: null })),
    ...body.lines,
    ...body.added.map((added) => ({ receiptText: added.receiptText, itemId: idOf.get(cleanName(added.name))! })),
  ]
  for (const line of learned) {
    if (!line.receiptText) continue
    await tx.query(
      `INSERT INTO receipt_names (household_id, text, item_id) VALUES ($1, $2, $3)
       ON CONFLICT (household_id, text) DO UPDATE SET item_id = excluded.item_id`,
      [householdId, line.receiptText, line.itemId],
    )
  }
  return { id: shopId, isNew: true }
}

/** The newest shop by someone else that this person has not seen, since they joined, at most 7 days old. */
export async function latestNews(db: Db, householdId: string, userId: string): Promise<ShopNews | null> {
  const [row] = await db.query<{ id: string; by_name: string; got: number; needed: number }>(
    `SELECT s.id, s.by_name, jsonb_array_length(s.got) AS got, jsonb_array_length(s.needed) AS needed
     FROM shops s
     JOIN users u ON u.id = $2 AND u.household_id = s.household_id
     LEFT JOIN shop_seen v ON v.user_id = u.id AND v.household_id = s.household_id
     WHERE s.household_id = $1 AND s.user_id <> u.id
       AND s.created_at > u.joined_at
       AND s.created_at > now() - interval '7 days'
       AND (v.seen_until IS NULL OR s.created_at > v.seen_until)
     ORDER BY s.created_at DESC, s.id LIMIT 1`,
    [householdId, userId],
  )
  return row ? { id: row.id, byName: row.by_name, got: row.got, needed: row.needed } : null
}

export async function receiptNames(db: Db, householdId: string): Promise<ListData['receiptNames']> {
  const rows = await db.query<{ text: string; item_id: string | null }>(
    'SELECT text, item_id FROM receipt_names WHERE household_id = $1',
    [householdId],
  )
  // Not assigned one by one: a line that reads "__proto__" is a name like any other.
  return Object.fromEntries(rows.map((row) => [row.text, row.item_id]))
}

async function itemPurchases(db: Db, householdId: string, itemId: string): Promise<ItemPurchases> {
  const [item] = await db.query('SELECT 1 FROM items WHERE id = $1 AND household_id = $2', [itemId, householdId])
  if (!item) throw notFound()
  const select = async (order: string, limit: number, only = 'true'): Promise<Purchase[]> => {
    const rows = await db.query<{ id: string; store: string; bought_on: string; quantity: number; cents: number }>(
      `SELECT p.id, s.store, s.bought_on::text AS bought_on, p.quantity, p.cents
       FROM purchases p JOIN shops s ON s.id = p.shop_id
       WHERE p.item_id = $1 AND s.household_id = $2 AND ${only}
       ORDER BY ${order} LIMIT ${limit}`,
      [itemId, householdId],
    )
    return rows.map((row) => ({
      id: row.id,
      store: row.store,
      boughtOn: row.bought_on,
      quantity: row.quantity,
      unitCents: unitCents(row.cents, row.quantity),
    }))
  }
  const newest = 's.bought_on DESC, s.created_at DESC, p.id'
  const purchases = await select(newest, PURCHASES_SHOWN)
  // One that came free is listed, and is not a price to compare with.
  const unit = 'round(p.cents::numeric / p.quantity)'
  const [best] = await select(`${unit}, ${newest}`, 1, `${unit} > 0`)
  return { best: best ?? null, last: purchases[0] ?? null, purchases }
}

type ById = { Params: { id: string } }

export async function shopRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts
  const { inHousehold } = guards(db)
  const member = { onRequest: inHousehold }

  app.post('/api/shops', member, async (req, reply) => {
    const body = parse(shopBody, req.body)
    const { id, isNew } = await db.tx((tx) => finishShop(tx, req.householdId, req.userId, body))
    reply.code(isNew ? 201 : 200)
    return readShop(db, req.householdId, req.userId, id)
  })

  app.get<ById>('/api/shops/:id', member, async (req) =>
    readShop(db, req.householdId, req.userId, checkId(req.params.id)))

  app.post<ById>('/api/shops/:id/seen', member, async (req, reply) => {
    // Copied inside the database: a JavaScript date would lose the microseconds.
    const marked = await db.query(
      `INSERT INTO shop_seen (user_id, household_id, seen_until)
       SELECT $3::uuid, household_id, created_at FROM shops WHERE id = $1 AND household_id = $2
       ON CONFLICT (user_id, household_id)
       DO UPDATE SET seen_until = GREATEST(shop_seen.seen_until, excluded.seen_until)
       RETURNING 1`,
      [checkId(req.params.id), req.householdId, req.userId],
    )
    if (marked.length === 0) throw notFound()
    return reply.code(204).send()
  })

  app.get<ById>('/api/items/:id/purchases', member, async (req) =>
    itemPurchases(db, req.householdId, checkId(req.params.id)))
}
