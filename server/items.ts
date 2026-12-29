import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { cleanName } from '../shared/names.js'
import {
  ADDITIONS_LIMIT, BAD_PHOTO_MESSAGE, BATCH_MAX, BATCH_MESSAGE, BATCH_QUANTITY_MESSAGE, DELTA_MESSAGE, ITEM_NAME,
  MAX_PHOTO_BYTES, MAX_QUANTITY, QUANTITY_MESSAGE, REQUEST_ID_MESSAGE,
} from '../shared/rules.js'
import type { Addition, Item, ListData } from '../shared/types.js'
import { addItems, lockForAdding } from './additions.js'
import { guards } from './auth.js'
import type { Db } from './db.js'
import { AppError, checkId, isMissingReference, nameSchema, notFound, parse } from './errors.js'
import { checkSection, listSections } from './sections.js'
import { latestNews, receiptNames } from './shops.js'

const PHOTO_TYPES: Record<string, (bytes: Buffer) => boolean> = {
  'image/jpeg': (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
}

interface ItemRow {
  id: string
  name: string
  quantity: number
  section_id: string | null
  photo_version: number | null
}

/** Always filtered by household, so another household's item does not exist here. */
async function selectItems(db: Db, householdId: string, itemId?: string): Promise<Item[]> {
  const rows = await db.query<ItemRow>(
    `SELECT i.id, i.name, i.quantity, i.section_id, p.version AS photo_version
     FROM items i LEFT JOIN item_photos p ON p.item_id = i.id
     WHERE i.household_id = $1 ${itemId ? 'AND i.id = $2' : ''}
     ORDER BY i.created_at, i.id`,
    itemId ? [householdId, itemId] : [householdId],
  )
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    quantity: row.quantity,
    sectionId: row.section_id,
    photoUrl: row.photo_version === null ? null : `/api/items/${row.id}/photo?v=${row.photo_version}`,
  }))
}

async function getItem(db: Db, householdId: string, itemId: string): Promise<Item> {
  const [item] = await selectItems(db, householdId, itemId)
  if (!item) throw notFound()
  return item
}

const itemName = nameSchema(ITEM_NAME.label, ITEM_NAME.max)
const sectionId = z.string('Choose a section.').nullable()

const createBody = z.object({
  name: itemName,
  quantity: z.int(QUANTITY_MESSAGE).min(0, QUANTITY_MESSAGE).max(MAX_QUANTITY, QUANTITY_MESSAGE),
  sectionId,
}, 'Enter a name and a quantity.')

const batchBody = z.object({
  requestId: z.guid(REQUEST_ID_MESSAGE),
  items: z.array(z.object({
    name: itemName,
    quantity: z.int(BATCH_QUANTITY_MESSAGE).min(1, BATCH_QUANTITY_MESSAGE).max(MAX_QUANTITY, BATCH_QUANTITY_MESSAGE),
    sectionId,
  }, BATCH_MESSAGE), BATCH_MESSAGE).min(1, BATCH_MESSAGE).max(BATCH_MAX, BATCH_MESSAGE),
}, BATCH_MESSAGE)

const patchBody = z.object({ name: itemName.optional(), sectionId: sectionId.optional() }, 'Nothing to change.')

const adjustBody = z.object({
  delta: z.int(DELTA_MESSAGE).min(-MAX_QUANTITY, DELTA_MESSAGE).max(MAX_QUANTITY, DELTA_MESSAGE)
    .refine((n) => n !== 0, DELTA_MESSAGE),
}, DELTA_MESSAGE)

/** The household is locked while adding, so only a section can have gone meanwhile. */
const sectionGone = (err: unknown): never => {
  throw isMissingReference(err) ? notFound() : err
}

type ById = { Params: { id: string } }

export async function itemRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts
  const { inHousehold } = guards(db)
  const member = { onRequest: inHousehold }

  app.get('/api/list', member, async (req): Promise<ListData> => ({
    sections: await listSections(db, req.householdId),
    items: await selectItems(db, req.householdId),
    news: await latestNews(db, req.householdId, req.userId),
    receiptNames: await receiptNames(db, req.householdId),
  }))

  app.post('/api/items', member, async (req, reply) => {
    const body = parse(createBody, req.body)
    const id = await db.tx(async (tx) => {
      await lockForAdding(tx, req.householdId)
      await checkSection(tx, req.householdId, body.sectionId)
      return (await addItems(tx, req.householdId, [body]))[0]!
    }).catch(sectionGone)
    reply.code(201)
    return getItem(db, req.householdId, id)
  })

  app.post('/api/items/batch', member, async (req, reply) => {
    const { requestId, items } = parse(batchBody, req.body)
    const { ids, again } = await db.tx(async (tx) => {
      // Also makes a second send of one request wait for the first.
      await lockForAdding(tx, req.householdId)
      const [done] = await tx.query<{ item_ids: string[] }>(
        'SELECT item_ids FROM batches WHERE household_id = $1 AND request_id = $2',
        [req.householdId, requestId],
      )
      if (done) return { ids: done.item_ids, again: true }
      for (const id of new Set(items.map((item) => item.sectionId))) await checkSection(tx, req.householdId, id)
      const ids = await addItems(tx, req.householdId, items)
      await tx.query('INSERT INTO batches (household_id, request_id, item_ids) VALUES ($1, $2, $3)',
        [req.householdId, requestId, ids])
      return { ids, again: false }
    }).catch(sectionGone)
    const all = new Map((await selectItems(db, req.householdId)).map((item) => [item.id, item]))
    reply.code(again ? 200 : 201)
    // Each in its place: an item removed since is a null.
    return { items: ids.map((id) => all.get(id) ?? null) }
  })

  app.get('/api/additions', member, async (req): Promise<{ additions: Addition[] }> => {
    const rows = await db.query<{ key: string; name: string; section_id: string | null }>(
      `SELECT key, name, section_id FROM additions WHERE household_id = $1
       ORDER BY count DESC, last_added DESC, key LIMIT $2`,
      [req.householdId, ADDITIONS_LIMIT],
    )
    const photos = new Map<string, string>()
    for (const item of await selectItems(db, req.householdId)) {
      const key = cleanName(item.name)
      if (item.photoUrl && !photos.has(key)) photos.set(key, item.photoUrl)
    }
    return {
      additions: rows.map((row) => ({ name: row.name, sectionId: row.section_id, photoUrl: photos.get(row.key) ?? null })),
    }
  })

  app.patch<ById>('/api/items/:id', member, async (req) => {
    const id = checkId(req.params.id)
    const body = parse(patchBody, req.body)
    if (body.sectionId !== undefined) await checkSection(db, req.householdId, body.sectionId)
    await db.query(
      `UPDATE items SET name = COALESCE($3::text, name),
         section_id = CASE WHEN $4::boolean THEN $5::uuid ELSE section_id END
       WHERE id = $1 AND household_id = $2`,
      [id, req.householdId, body.name ?? null, body.sectionId !== undefined, body.sectionId ?? null],
    )
    return getItem(db, req.householdId, id)
  })

  app.post<ById>('/api/items/:id/adjust', member, async (req) => {
    const id = checkId(req.params.id)
    const { delta } = parse(adjustBody, req.body)
    // One statement, so two people tapping at once both count.
    await db.query(
      'UPDATE items SET quantity = LEAST(999, GREATEST(0, quantity + $3::integer)) WHERE id = $1 AND household_id = $2',
      [id, req.householdId, delta],
    )
    return getItem(db, req.householdId, id)
  })

  app.delete<ById>('/api/items/:id', member, async (req, reply) => {
    const deleted = await db.query(
      'DELETE FROM items WHERE id = $1 AND household_id = $2 RETURNING id',
      [checkId(req.params.id), req.householdId],
    )
    if (deleted.length === 0) throw notFound()
    return reply.code(204).send()
  })

  app.get<ById & { Querystring: { v?: string } }>('/api/items/:id/photo', member, async (req, reply) => {
    const [photo] = await db.query<{ content_type: string; bytes: Uint8Array; version: number }>(
      `SELECT p.content_type, p.bytes, p.version FROM item_photos p JOIN items i ON i.id = p.item_id
       WHERE i.id = $1 AND i.household_id = $2`,
      [checkId(req.params.id), req.householdId],
    )
    if (!photo) throw notFound()
    // A new photo gets a new address. Any other address may show something else next time.
    const isCurrent = req.query.v === String(photo.version)
    return reply
      .type(photo.content_type)
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', isCurrent ? 'private, max-age=31536000, immutable' : 'private, no-cache')
      .send(Buffer.from(photo.bytes))
  })

  // Its own scope: only this route accepts image bodies, and it accepts nothing else.
  await app.register(async (upload) => {
    upload.removeAllContentTypeParsers()
    upload.addContentTypeParser(Object.keys(PHOTO_TYPES), { parseAs: 'buffer' }, async (_req: unknown, body: Buffer) => body)

    upload.put<ById>('/api/items/:id/photo', { ...member, bodyLimit: MAX_PHOTO_BYTES }, async (req) => {
      const id = checkId(req.params.id)
      const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()
      const bytes = req.body
      if (!Buffer.isBuffer(bytes) || !PHOTO_TYPES[type]?.(bytes)) {
        throw new AppError(400, 'bad_photo', BAD_PHOTO_MESSAGE)
      }
      await db.tx(async (tx) => {
        // Locked, so the item cannot be removed between this check and the insert.
        const [item] = await tx.query(
          'SELECT 1 FROM items WHERE id = $1 AND household_id = $2 FOR UPDATE',
          [id, req.householdId],
        )
        if (!item) throw notFound()
        await tx.query(
          `INSERT INTO item_photos (item_id, content_type, bytes) VALUES ($1, $2, $3)
           ON CONFLICT (item_id) DO UPDATE
           SET content_type = excluded.content_type, bytes = excluded.bytes, version = item_photos.version + 1`,
          [id, type, bytes],
        )
      })
      return getItem(db, req.householdId, id)
    })
  })
}
