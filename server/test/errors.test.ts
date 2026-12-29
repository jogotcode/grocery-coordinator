import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildApp } from '../app.js'
import type { Db } from '../db.js'
import { addItem, call, founder, startApp, type TestApp } from './helpers.js'

let t: TestApp
beforeAll(async () => { t = await startApp() })
afterAll(async () => { await t.close() })

const errorBody = (code: string) => ({ error: { code, message: expect.any(String) } })

test('a malformed URL gets the usual error shape', async () => {
  const res = await call(t.app, null, 'GET', '/api/invites/%zz')
  expect(res.statusCode).toBe(400)
  expect(res.json()).toEqual(errorBody('bad_request'))
})

test('an over-long URL part gets the usual error shape', async () => {
  const res = await call(t.app, null, 'GET', `/api/invites/${'A'.repeat(150)}`)
  expect(res.statusCode).toBe(414)
  expect(res.json()).toEqual(errorBody('bad_request'))
})

test('an over-large JSON body is not called a file', async () => {
  const res = await call(t.app, null, 'POST', '/api/auth/signin', { email: 'a'.repeat(2 * 1024 * 1024) })
  expect(res.statusCode).toBe(413)
  expect(res.json()).toEqual({ error: { code: 'too_large', message: 'That is too much to send at once.' } })
})

describe('something removed while an item or section is being added', () => {
  /** `db`, with `meanwhile` run just before its next insert into `table`, in or out of a transaction. */
  const watched = (db: Db, table: string, meanwhile: (db: Db) => Promise<unknown>): Db => ({
    ...db,
    async query<T>(sql: string, params?: unknown[]) {
      if (sql.includes(`INSERT INTO ${table} `)) await meanwhile(db)
      return db.query<T>(sql, params)
    },
    tx: (fn) => db.tx((tx) => fn(watched(tx, table, meanwhile))),
  })
  const racing = (table: 'items' | 'sections', meanwhile: (db: Db) => Promise<unknown>) =>
    buildApp({ db: watched(t.db, table, meanwhile), rateLimit: false })
  const deleteHousehold = (id: string) => () => t.db.query('DELETE FROM households WHERE id = $1', [id])
  const newSection = async (token: string) =>
    (await call(t.app, token, 'POST', '/api/sections', { name: 'Fruit' })).json<{ id: string }>().id

  test('a deleted household is 409 for an item', async () => {
    const { token, household } = await founder(t.app)
    const sectionId = await newSection(token)
    for (const section of [null, sectionId]) {
      const person = section === null ? await founder(t.app) : { token, household }
      // Items are added with the household locked, so it can only go before that: between the
      // sign-in check and the start of the transaction.
      const tx: Db['tx'] = async (fn) => {
        await deleteHousehold(person.household.id)()
        return t.db.tx(fn)
      }
      const app = await buildApp({ db: { ...t.db, tx }, rateLimit: false })
      const res = await call(app, person.token, 'POST', '/api/items', { name: 'Milk', quantity: 1, sectionId: section })
      expect(res.statusCode).toBe(409)
      expect(res.json()).toEqual(errorBody('no_household'))
      await app.close()
    }
  })

  test('a deleted household is 409 for a section', async () => {
    const { token, household } = await founder(t.app)
    const app = await racing('sections', deleteHousehold(household.id))
    const res = await call(app, token, 'POST', '/api/sections', { name: 'Dairy' })
    expect(res.statusCode).toBe(409)
    expect(res.json()).toEqual(errorBody('no_household'))
    await app.close()
  })

  test('a deleted section is still 404', async () => {
    const { token } = await founder(t.app)
    await addItem(t.app, token)
    const sectionId = await newSection(token)
    const app = await racing('items', (db) => db.query('DELETE FROM sections WHERE id = $1', [sectionId]))
    const res = await call(app, token, 'POST', '/api/items', { name: 'Milk', quantity: 1, sectionId })
    expect(res.statusCode).toBe(404)
    expect(res.json()).toEqual(errorBody('not_found'))
    await app.close()
  })
})
