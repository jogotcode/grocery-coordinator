import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { isNoSection, NO_SECTION_TAKEN } from '../shared/noSection.js'
import { SECTION_NAME } from '../shared/rules.js'
import type { Section } from '../shared/types.js'
import { guards } from './auth.js'
import type { Db } from './db.js'
import { checkId, isMissingReference, nameSchema, noHousehold, notFound, parse } from './errors.js'

export function listSections(db: Db, householdId: string): Promise<Section[]> {
  return db.query<Section>(
    'SELECT id, name FROM sections WHERE household_id = $1 ORDER BY created_at, id',
    [householdId],
  )
}

/** Throws 404 unless the section is one of this household's. */
export async function checkSection(db: Db, householdId: string, sectionId: string | null) {
  if (sectionId === null) return
  const [section] = await db.query(
    'SELECT 1 FROM sections WHERE id = $1 AND household_id = $2',
    [checkId(sectionId), householdId],
  )
  if (!section) throw notFound()
}

const createBody = z.object({
  name: nameSchema(SECTION_NAME.label, SECTION_NAME.max).refine((name) => !isNoSection(name), NO_SECTION_TAKEN),
}, 'Enter a section name.')

export async function sectionRoutes(app: FastifyInstance, opts: { db: Db }) {
  const { db } = opts
  const { inHousehold } = guards(db)

  app.post('/api/sections', { onRequest: inHousehold }, async (req, reply) => {
    const { name } = parse(createBody, req.body)
    const [created] = await db.query<Section>(
      `INSERT INTO sections (household_id, name) VALUES ($1, $2)
       ON CONFLICT (household_id, lower(name)) DO NOTHING RETURNING id, name`,
      [req.householdId, name],
    ).catch((err) => {
      // The household was deleted after the sign-in check.
      throw isMissingReference(err) ? noHousehold() : err
    })
    if (created) return reply.code(201).send(created)
    const [existing] = await db.query<Section>(
      'SELECT id, name FROM sections WHERE household_id = $1 AND lower(name) = lower($2)',
      [req.householdId, name],
    )
    return existing
  })
}
