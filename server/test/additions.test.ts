import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Addition, Item, ListData, Section } from '../../shared/types.js'
import { openDb } from '../db.js'
import { addItem, call, founder, startApp, type TestApp } from './helpers.js'

let t: TestApp
beforeAll(async () => { t = await startApp() })
afterAll(async () => { await t.close() })

const entry = (name: string, quantity = 1, sectionId: string | null = null) => ({ name, quantity, sectionId })
const batch = (token: string, items: unknown, requestId: unknown = randomUUID()) =>
  call(t.app, token, 'POST', '/api/items/batch', { requestId, items })
const added = async (token: string, ...items: ReturnType<typeof entry>[]) => {
  const res = await batch(token, items)
  expect(res.statusCode, res.body).toBe(201)
  return res.json<{ items: Item[] }>().items
}
const list = async (token: string) => (await call(t.app, token, 'GET', '/api/list')).json<ListData>()
const history = async (token: string) =>
  (await call(t.app, token, 'GET', '/api/additions')).json<{ additions: Addition[] }>().additions
const section = async (token: string, name: string) =>
  (await call(t.app, token, 'POST', '/api/sections', { name })).json<Section>()
const summary = (items: Item[]) => items.map((item) => [item.name, item.quantity])
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

describe('adding several items at once', () => {
  it('adds them all and returns them in the order sent', async () => {
    const a = await founder(t.app)
    const fruit = await section(a.token, 'Fruit')
    const names = ['Kiwi', 'Apple', 'Mango', 'Fig', 'Date', 'Plum', 'Pear', 'Lime']
    const items = await added(a.token, ...names.map((name, n) => entry(` ${name} `, n + 1, fruit.id)))
    expect(items.map((item) => item.name)).toEqual(names)
    expect(items[0]).toEqual({ id: expect.any(String), name: 'Kiwi', quantity: 1, sectionId: fruit.id, photoUrl: null })
    expect((await list(a.token)).items).toEqual(items)
  })

  it('raises the quantity of a name the household has, which keeps its section and photo', async () => {
    const a = await founder(t.app)
    const fruit = await section(a.token, 'Fruit')
    const [milk] = await added(a.token, entry('Oat  Milk', 998))
    await call(t.app, a.token, 'PUT', `/api/items/${milk!.id}/photo`, png, { 'content-type': 'image/png' })
    const [again] = await added(a.token, entry('  oat milk ', 5, fruit.id))
    expect(again).toEqual({ ...milk, quantity: 999, photoUrl: expect.stringContaining(milk!.id) })
    expect((await list(a.token)).items).toEqual([again])
  })

  it('raises the oldest of two items that already share a name, and keeps both', async () => {
    const a = await founder(t.app)
    for (const [name, quantity, at] of [['Eggs', 2, '2026-01-01'], ['eggs', 7, '2026-02-01']] as const) {
      await t.db.query('INSERT INTO items (household_id, name, quantity, created_at) VALUES ($1, $2, $3, $4)',
        [a.household.id, name, quantity, at])
    }
    await added(a.token, entry('EGGS', 1))
    expect(summary((await list(a.token)).items)).toEqual([['Eggs', 3], ['eggs', 7]])
  })

  it('makes one item of two entries with a name, and returns it twice', async () => {
    const a = await founder(t.app)
    const items = await added(a.token, entry('Rice', 2), entry('rice', 3))
    expect(items[0]).toEqual(items[1])
    expect(summary((await list(a.token)).items)).toEqual([['Rice', 5]])
  })

  it('counts a repeated request once, with null where an item has since gone', async () => {
    const a = await founder(t.app)
    const requestId = randomUUID()
    const body = [entry('Rice', 2), entry('Beans', 1)]
    const first = (await batch(a.token, body, requestId)).json<{ items: Item[] }>().items
    const again = await batch(a.token, body, requestId)
    expect(again.statusCode).toBe(200)
    expect(again.json()).toEqual({ items: first })
    expect(summary((await list(a.token)).items)).toEqual([['Rice', 2], ['Beans', 1]])
    expect((await history(a.token)).map((one) => one.name).sort()).toEqual(['Beans', 'Rice'])

    await call(t.app, a.token, 'DELETE', `/api/items/${first[0]!.id}`)
    expect((await batch(a.token, body, requestId)).json()).toEqual({ items: [null, first[1]] })
    expect((await list(a.token)).items).toHaveLength(1)

    // Another household's requests are its own.
    const b = await founder(t.app)
    expect((await batch(b.token, body, requestId)).statusCode).toBe(201)
  })

  it('makes one item when two people add a name at once, and one batch of a request sent twice', async () => {
    const a = await founder(t.app)
    await Promise.all(Array.from({ length: 6 }, (_, n) =>
      added(a.token, entry(n % 2 ? 'Tea' : 'Salt'), entry(n % 2 ? 'Salt' : 'Tea'))))
    expect(summary((await list(a.token)).items).sort()).toEqual([['Salt', 6], ['Tea', 6]])
    const requestId = randomUUID()
    const both = await Promise.all([1, 2].map(() => batch(a.token, [entry('Oil')], requestId)))
    expect(both.map((res) => res.statusCode).sort()).toEqual([200, 201])
    expect(summary((await list(a.token)).items)).toContainEqual(['Oil', 1])
  })

  it('refuses a bad request and adds none of it', async () => {
    const a = await founder(t.app)
    const other = await founder(t.app)
    const theirs = await section(other.token, 'Theirs')
    const many = (count: number) => Array.from({ length: count }, (_, n) => entry(`Item ${n}`))
    for (const [items, message] of [
      [[], 'Add 1 to 50 items at once.'],
      [many(51), 'Add 1 to 50 items at once.'],
      [[entry('Rice', 0)], 'Each quantity must be a whole number from 1 to 999.'],
      [[entry('Rice', 1000)], 'Each quantity must be a whole number from 1 to 999.'],
      [[entry('Rice'), entry('  ')], 'The item name must be 1 to 80 characters.'],
    ] as const) {
      const res = await batch(a.token, items)
      expect([res.statusCode, res.json().error.message]).toEqual([400, message])
    }
    expect((await batch(a.token, [entry('Rice')], 'soon')).statusCode).toBe(400)
    expect((await batch(a.token, [entry('Rice'), entry('Milk', 1, theirs.id)])).statusCode).toBe(404)
    expect((await list(a.token)).items).toEqual([])
    expect(await history(a.token)).toEqual([])
    expect((await batch(a.token, many(50))).statusCode).toBe(201)
  })

  it('the one-item route raises too, and counts', async () => {
    const a = await founder(t.app)
    const first = await addItem(t.app, a.token, 'Bananas', 2)
    const again = await addItem(t.app, a.token, ' bananas', 3)
    expect(again).toEqual({ ...first, quantity: 5 })
    await addItem(t.app, a.token, 'Apples')
    expect((await history(a.token)).map((one) => one.name)).toEqual(['bananas', 'Apples'])
  })
})

describe('frequent additions', () => {
  it('lists the most often added first, then the most recent, up to 30', async () => {
    const a = await founder(t.app)
    for (let n = 1; n <= 31; n++) await added(a.token, entry(`Item ${n}`))
    await added(a.token, entry('item 2'))
    await added(a.token, entry('ITEM  2'), entry('Item 3'))
    const names = (await history(a.token)).map((one) => one.name)
    expect(names).toHaveLength(30)
    expect(names.slice(0, 4)).toEqual(['ITEM 2', 'Item 3', 'Item 31', 'Item 30'])
  })

  it('keeps the last section, gives the photo of an item there, and outlives removal', async () => {
    const a = await founder(t.app)
    const dairy = await section(a.token, 'Dairy')
    const [milk] = await added(a.token, entry('Milk', 1, dairy.id))
    const photo = await call(t.app, a.token, 'PUT', `/api/items/${milk!.id}/photo`, png, { 'content-type': 'image/png' })
    expect(await history(a.token))
      .toEqual([{ name: 'Milk', sectionId: dairy.id, photoUrl: photo.json<Item>().photoUrl }])
    await call(t.app, a.token, 'DELETE', `/api/items/${milk!.id}`)
    expect(await history(a.token)).toEqual([{ name: 'Milk', sectionId: dairy.id, photoUrl: null }])
    await t.db.query('DELETE FROM sections WHERE id = $1', [dairy.id])
    expect(await history(a.token)).toEqual([{ name: 'Milk', sectionId: null, photoUrl: null }])
    // Nobody else's.
    expect(await history((await founder(t.app)).token)).toEqual([])
  })

  it('needs a household', async () => {
    expect((await call(t.app, null, 'GET', '/api/additions')).statusCode).toBe(401)
  })

  it('counts items from before there was a history once, however often the server starts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'additions-'))
    try {
      const first = await openDb(undefined, dir)
      const [home] = await first.query<{ id: string }>(
        `INSERT INTO households (name, code, founder_id) VALUES ('Old', 'OLDOLD', gen_random_uuid()) RETURNING id`)
      for (const [name, at] of [['Oat  Milk ', '2026-01-01'], ['oat\u00a0milk', '2026-02-01'], ['Éclairs', '2026-03-01']]) {
        await first.query('INSERT INTO items (household_id, name, quantity, created_at) VALUES ($1, $2, 1, $3)',
          [home!.id, name, at])
      }
      await first.close()
      for (let start = 0; start < 2; start++) {
        const db = await openDb(undefined, dir)
        expect(await db.query('SELECT key, name, count FROM additions ORDER BY count DESC, key')).toEqual([
          { key: 'oat milk', name: 'oat milk', count: 2 },
          { key: 'éclairs', name: 'Éclairs', count: 1 },
        ])
        await db.close()
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }, 60_000)
})
