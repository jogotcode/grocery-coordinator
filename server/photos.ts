/** A picture kept for an item or a recipe: what is accepted, who may read it, and for how long. */
import type { FastifyInstance, RouteShorthandOptions } from 'fastify'
import { BAD_PHOTO_MESSAGE, MAX_PHOTO_BYTES } from '../shared/rules.js'
import type { Db } from './db.js'
import { AppError, checkId, notFound } from './errors.js'

const PHOTO_TYPES: Record<string, (bytes: Buffer) => boolean> = {
  'image/jpeg': (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
}

type ById = { Params: { id: string } }

/** `PUT` and `GET` of one photo. The table names are the code's own, never anything sent. */
export async function photoRoutes(app: FastifyInstance, opts: {
  db: Db
  member: RouteShorthandOptions
  path: string
  table: 'item_photos' | 'recipe_photos'
  key: 'item_id' | 'recipe_id'
  owner: 'items' | 'recipes'
  /** A condition on the owner, as `o`, for one that still exists. */
  live?: string
  /** What a new photo answers with. */
  answer(householdId: string, id: string): Promise<unknown>
}) {
  const { db, member, path, table, key, owner, live = 'true' } = opts

  app.get<ById & { Querystring: { v?: string } }>(path, member, async (req, reply) => {
    const [photo] = await db.query<{ content_type: string; bytes: Uint8Array; version: number }>(
      `SELECT p.content_type, p.bytes, p.version FROM ${table} p JOIN ${owner} o ON o.id = p.${key}
       WHERE o.id = $1 AND o.household_id = $2 AND ${live}`,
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

    upload.put<ById>(path, { ...member, bodyLimit: MAX_PHOTO_BYTES }, async (req) => {
      const id = checkId(req.params.id)
      const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase()
      const bytes = req.body
      if (!Buffer.isBuffer(bytes) || !PHOTO_TYPES[type]?.(bytes)) {
        throw new AppError(400, 'bad_photo', BAD_PHOTO_MESSAGE)
      }
      await db.tx(async (tx) => {
        // Locked, so it cannot be removed between this check and the insert.
        const [there] = await tx.query(
          `SELECT 1 FROM ${owner} o WHERE o.id = $1 AND o.household_id = $2 AND ${live} FOR UPDATE`,
          [id, req.householdId],
        )
        if (!there) throw notFound()
        await tx.query(
          `INSERT INTO ${table} (${key}, content_type, bytes) VALUES ($1, $2, $3)
           ON CONFLICT (${key}) DO UPDATE
           SET content_type = excluded.content_type, bytes = excluded.bytes, version = ${table}.version + 1`,
          [id, type, bytes],
        )
      })
      return opts.answer(req.householdId, id)
    })
  })
}
