import { randomUUID } from 'node:crypto'
import type { FastifyInstance, InjectOptions } from 'fastify'
import type { Item, Me } from '../../shared/types.js'
import { buildApp } from '../app.js'
import { openDb, type Db } from '../db.js'

export interface TestApp {
  app: FastifyInstance
  db: Db
  close(): Promise<void>
}

export async function startApp(opts: { rateLimit?: boolean } = {}): Promise<TestApp> {
  const db = await openDb()
  const app = await buildApp({ db, rateLimit: opts.rateLimit ?? false })
  return {
    app,
    db,
    async close() {
      await app.close()
      await db.close()
    },
  }
}

/** A request made the way a native client makes it: with a bearer token. */
export function call(
  app: FastifyInstance,
  token: string | null,
  method: NonNullable<InjectOptions['method']>,
  url: string,
  payload?: InjectOptions['payload'],
  headers: Record<string, string> = {},
) {
  return app.inject({
    method,
    url,
    payload,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
  })
}

let counter = 0

export async function signUp(app: FastifyInstance, name = 'Sam') {
  // Unique across runs too, for the tests that reuse a real database.
  const email = `person${++counter}-${randomUUID()}@example.com`
  const res = await call(app, null, 'POST', '/api/auth/signup', { name, email, password: 'password123' })
  if (res.statusCode !== 201) throw new Error(`sign-up failed: ${res.body}`)
  const body = res.json<Me & { token: string }>()
  return { token: body.token, user: body.user, email }
}

/** A new person who has started a household. */
export async function founder(app: FastifyInstance, householdName = 'Home') {
  const person = await signUp(app)
  const res = await call(app, person.token, 'POST', '/api/household', { name: householdName })
  if (res.statusCode !== 201) throw new Error(`household failed: ${res.body}`)
  return { ...person, household: res.json<Me>().household! }
}

export async function addItem(app: FastifyInstance, token: string, name = 'Bananas', quantity = 1) {
  const res = await call(app, token, 'POST', '/api/items', { name, quantity, sectionId: null })
  if (res.statusCode !== 201) throw new Error(`add item failed: ${res.body}`)
  return res.json<Item>()
}
