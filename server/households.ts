import type { FastifyInstance, RouteShorthandOptions } from 'fastify'
import { randomInt } from 'node:crypto'
import { z } from 'zod'
import type { Me, Member } from '../shared/types.js'
import { guards } from './auth.js'
import type { Db } from './db.js'
import { AppError, nameSchema, parse } from './errors.js'

const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

const newCode = () => Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')

/** People type codes in lower case, with spaces or dashes. */
const cleanCode = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, '')

const badCode = () => new AppError(404, 'bad_code', 'That invite code does not match a household.')
const alreadyIn = () => new AppError(409, 'already_in_household', 'You are already in a household.')

export async function getMe(db: Db, userId: string): Promise<Me> {
  const [row] = await db.query<{
    id: string; name: string; email: string
    household_id: string | null; household_name: string; code: string; founder_id: string
  }>(
    `SELECT u.id, u.name, u.email, u.household_id, h.name AS household_name, h.code, h.founder_id
     FROM users u LEFT JOIN households h ON h.id = u.household_id WHERE u.id = $1`,
    [userId],
  )
  if (!row) throw new AppError(401, 'signed_out', 'Please sign in.')
  const user = { id: row.id, name: row.name, email: row.email }
  if (!row.household_id) return { user, household: null }

  const members = await db.query<{ id: string; name: string; joined_at: Date }>(
    'SELECT id, name, joined_at FROM users WHERE household_id = $1 ORDER BY joined_at, id',
    [row.household_id],
  )
  return {
    user,
    household: {
      id: row.household_id,
      name: row.household_name,
      code: row.code,
      members: members.map((m): Member => ({
        id: m.id, name: m.name, joinedAt: m.joined_at.toISOString(), isFounder: m.id === row.founder_id,
      })),
    },
  }
}

/** Locks the person's row, so two requests cannot put them in two households. */
async function lockMembership(tx: Db, userId: string): Promise<string | null> {
  const [row] = await tx.query<{ household_id: string | null }>(
    'SELECT household_id FROM users WHERE id = $1 FOR UPDATE',
    [userId],
  )
  return row?.household_id ?? null
}

async function moveIn(tx: Db, userId: string, householdId: string) {
  await tx.query('UPDATE users SET household_id = $1, joined_at = now() WHERE id = $2', [householdId, userId])
}

const createBody = z.object({ name: nameSchema('The household name', 60) }, 'Enter a household name.')
const joinBody = z.object({ code: z.string('Enter the invite code.') }, 'Enter the invite code.')

export async function householdRoutes(app: FastifyInstance, opts: { db: Db; limited: RouteShorthandOptions }) {
  const { db, limited } = opts
  const { signedIn, inHousehold } = guards(db)

  app.post('/api/household', { onRequest: signedIn }, async (req, reply) => {
    const { name } = parse(createBody, req.body)
    await db.tx(async (tx) => {
      if (await lockMembership(tx, req.userId)) throw alreadyIn()
      for (let attempt = 0; attempt < 5; attempt++) {
        const [household] = await tx.query<{ id: string }>(
          `INSERT INTO households (name, code, founder_id) VALUES ($1, $2, $3)
           ON CONFLICT (code) DO NOTHING RETURNING id`,
          [name, newCode(), req.userId],
        )
        if (household) return moveIn(tx, req.userId, household.id)
      }
      throw new Error('Could not find a free invite code')
    })
    reply.code(201)
    return getMe(db, req.userId)
  })

  // No automatic HEAD route: it would be a second, separately limited way to try codes.
  app.get<{ Params: { code: string } }>('/api/invites/:code', { ...limited, exposeHeadRoute: false }, async (req) => {
    const [household] = await db.query<{ name: string }>(
      'SELECT name FROM households WHERE code = $1',
      [cleanCode(req.params.code)],
    )
    if (!household) throw badCode()
    return { householdName: household.name }
  })

  app.post('/api/household/join', { ...limited, onRequest: signedIn }, async (req) => {
    const code = cleanCode(parse(joinBody, req.body).code)
    await db.tx(async (tx) => {
      // Household first, then person: `leave` locks in the same order.
      const [household] = await tx.query<{ id: string }>(
        'SELECT id FROM households WHERE code = $1 FOR UPDATE',
        [code],
      )
      if (!household) throw badCode()
      const current = await lockMembership(tx, req.userId)
      if (current === household.id) return
      if (current) throw alreadyIn()
      await moveIn(tx, req.userId, household.id)
    })
    return getMe(db, req.userId)
  })

  app.post('/api/household/leave', { onRequest: inHousehold }, async (req, reply) => {
    await db.tx(async (tx) => {
      await tx.query('SELECT id FROM households WHERE id = $1 FOR UPDATE', [req.householdId])
      await tx.query(
        'UPDATE users SET household_id = NULL, joined_at = NULL WHERE id = $1 AND household_id = $2',
        [req.userId, req.householdId],
      )
      await tx.query(
        `DELETE FROM households h WHERE h.id = $1
         AND NOT EXISTS (SELECT 1 FROM users u WHERE u.household_id = h.id)`,
        [req.householdId],
      )
    })
    return reply.code(204).send()
  })
}
