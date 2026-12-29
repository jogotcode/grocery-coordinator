import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { buildApp } from '../app.js'
import { openDb, type Db } from '../db.js'
import { addItem, call, founder } from './helpers.js'

// Needs a real Postgres: set TEST_DATABASE_URL to a database that may be written to.
const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)('the Postgres adapter', () => {
  let db: Db
  const probe = `tx_probe_${process.pid}`

  beforeAll(async () => {
    db = await openDb(url)
    await db.query(`CREATE TABLE ${probe} (n integer)`)
  })

  afterAll(async () => {
    await db.query(`DROP TABLE ${probe}`)
    await db.close()
  })

  const rows = () => db.query<{ n: number }>(`SELECT n FROM ${probe} ORDER BY n`)

  test('the schema applies twice', async () => {
    const again = await openDb(url)
    await again.close()
  })

  test('a transaction commits, and rolls back when it throws', async () => {
    await db.tx((tx) => tx.query(`INSERT INTO ${probe} VALUES (1)`))
    const failed = db.tx(async (tx) => {
      await tx.query(`INSERT INTO ${probe} VALUES (2)`)
      throw new Error('stop')
    })
    await expect(failed).rejects.toThrow('stop')
    expect(await rows()).toEqual([{ n: 1 }])
  })

  test('parallel adjusts all count', async () => {
    const app = await buildApp({ db, rateLimit: false })
    const { token } = await founder(app)
    const item = await addItem(app, token, 'Eggs', 1)
    const results = await Promise.all(
      Array.from({ length: 20 }, () => call(app, token, 'POST', `/api/items/${item.id}/adjust`, { delta: 1 })),
    )
    expect(results.map((r) => r.statusCode)).toEqual(Array(20).fill(200))
    const list = await call(app, token, 'GET', '/api/list')
    expect(list.json().items[0].quantity).toBe(21)
    await app.close()
  })

  test('shops at once on the same items all count, and a request sent twice counts once', async () => {
    const app = await buildApp({ db, rateLimit: false })
    const { token } = await founder(app)
    const milk = await addItem(app, token, 'Milk', 100)
    const eggs = await addItem(app, token, 'Eggs', 100)
    const shop = (requestId: string, itemIds: string[]) => call(app, token, 'POST', '/api/shops', {
      requestId, store: 'Store A', boughtOn: '2025-01-01',
      lines: itemIds.map((itemId) => ({ itemId, bought: 1, cents: 1 })),
      added: [{ name: 'Jam', bought: 1, cents: 1 }],
    })
    const twice = randomUUID()
    const results = await Promise.all([
      ...Array.from({ length: 10 }, (_, i) =>
        shop(randomUUID(), i % 2 ? [milk.id, eggs.id] : [eggs.id, milk.id])),
      ...Array.from({ length: 5 }, () => shop(twice, [milk.id])),
      ...Array.from({ length: 10 }, () => call(app, token, 'POST', `/api/items/${eggs.id}/adjust`, { delta: 1 })),
    ])
    expect(results.map((r) => r.statusCode).sort())
      .toEqual([...Array(14).fill(200), ...Array(11).fill(201)])
    const list = (await call(app, token, 'GET', '/api/list')).json()
    expect(list.items.map((i: { name: string; quantity: number }) => [i.name, i.quantity]))
      .toEqual([['Milk', 89], ['Eggs', 100], ['Jam', 0]])
    await app.close()
  })

  test('people adding the same names at once make one item of each, without deadlock', async () => {
    const app = await buildApp({ db, rateLimit: false })
    const { token } = await founder(app)
    const entry = (name: string) => ({ name, quantity: 1, sectionId: null })
    const results = await Promise.all(Array.from({ length: 20 }, (_, n) => {
      const items = n % 2 ? [entry('Tea'), entry('Salt')] : [entry('salt'), entry(' TEA ')]
      return call(app, token, 'POST', '/api/items/batch', { requestId: randomUUID(), items })
    }))
    expect(results.map((r) => r.statusCode)).toEqual(Array(20).fill(201))
    // And one request sent many times at once.
    const requestId = randomUUID()
    const same = await Promise.all(Array.from({ length: 10 }, () =>
      call(app, token, 'POST', '/api/items/batch', { requestId, items: [entry('Oil')] })))
    expect(same.map((r) => r.statusCode).sort()).toEqual([...Array(9).fill(200), 201])
    const list = await call(app, token, 'GET', '/api/list')
    const items = (list.json().items as { name: string; quantity: number }[])
      .map((item) => [item.name.toLowerCase(), item.quantity]).sort()
    expect(items).toEqual([['oil', 1], ['salt', 20], ['tea', 20]])
    await app.close()
  })

  test('recipes sent at once stay within the limit, and one request makes one', async () => {
    const app = await buildApp({ db, rateLimit: false })
    const { token, household } = await founder(app)
    await db.query(
      `INSERT INTO recipes (household_id, request_id, name, ingredients, steps)
       SELECT $1, gen_random_uuid(), 'R' || n, '[]', '[]' FROM generate_series(1, 195) n`,
      [household.id])
    const create = (requestId: string) => call(app, token, 'POST', '/api/recipes',
      { requestId, name: 'Soup', ingredients: [{ name: 'Leeks', amount: '' }], steps: [] })
    const twice = randomUUID()
    const same = await Promise.all(Array.from({ length: 10 }, () => create(twice)))
    expect(same.map((r) => r.statusCode).sort()).toEqual([...Array(9).fill(200), 201])
    const many = await Promise.all(Array.from({ length: 20 }, () => create(randomUUID())))
    expect(many.map((r) => r.statusCode).sort()).toEqual([...Array(4).fill(201), ...Array(16).fill(409)])
    await app.close()
  })

  test('a connection lost during a transaction fails it, and the pool keeps working', async () => {
    const lost = db.tx(async (tx) => {
      const [backend] = await tx.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
      await db.query('SELECT pg_terminate_backend($1)', [backend!.pid])
      // Long enough for the client to hear of it while no query is running.
      await sleep(200)
      await tx.query('SELECT 1')
    })
    await expect(lost).rejects.toThrow()
    // More than the pool holds, so a broken client left in it would show.
    const after = await Promise.all(
      Array.from({ length: 25 }, () => db.tx((tx) => tx.query<{ one: number }>('SELECT 1 AS one'))),
    )
    expect(after.flat()).toHaveLength(25)
  })
})
