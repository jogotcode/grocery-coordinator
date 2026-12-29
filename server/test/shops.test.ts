import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ITEM_GONE_MESSAGE, NOT_FOUND_MESSAGE, SHOP_DATE_MESSAGE, SHOP_DATE_OLD_MESSAGE } from '../../shared/rules.js'
import { matchReceipt } from '../../shared/receipt.js'
import type { Item, ItemPurchases, ListData, Shop } from '../../shared/types.js'
import { addItem, call, founder, signUp, startApp, type TestApp } from './helpers.js'

let t: TestApp
beforeAll(async () => { t = await startApp() })
afterAll(async () => { await t.close() })

/** A date this many days from today, in UTC. */
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

const list = async (token: string) => (await call(t.app, token, 'GET', '/api/list')).json<ListData>()
const quantities = async (token: string) =>
  Object.fromEntries((await list(token)).items.map((i) => [i.name, i.quantity]))
const body = (over: Record<string, unknown> = {}) =>
  ({ requestId: randomUUID(), store: 'Store A', boughtOn: day(), lines: [], added: [], ...over })
const post = (token: string, over: Record<string, unknown> = {}) =>
  call(t.app, token, 'POST', '/api/shops', body(over))
const line = (item: Item, bought = 1, cents = 100, receiptText?: string) =>
  ({ itemId: item.id, bought, cents, receiptText })
async function shop(token: string, over: Record<string, unknown>) {
  const res = await post(token, over)
  expect(res.statusCode, res.body).toBe(201)
  return res.json<Shop>()
}
const getShop = (token: string, id: string) => call(t.app, token, 'GET', `/api/shops/${id}`)
const seen = (token: string, id: string) => call(t.app, token, 'POST', `/api/shops/${id}/seen`)
const purchases = async (token: string, id: string) =>
  (await call(t.app, token, 'GET', `/api/items/${id}/purchases`)).json<ItemPurchases>()

/** A second person in the founder's household. */
async function join(code: string, name = 'Jordan') {
  const person = await signUp(t.app, name)
  const res = await call(t.app, person.token, 'POST', '/api/household/join', { code })
  expect(res.statusCode, res.body).toBe(200)
  return person
}

describe('finishing a shop', () => {
  it('lowers quantities, never below 0, and records what was got and what is still needed', async () => {
    const a = await founder(t.app)
    const bananas = await addItem(t.app, a.token, 'Bananas', 6)
    const milk = await addItem(t.app, a.token, 'Milk', 1)
    const eggs = await addItem(t.app, a.token, 'Eggs', 3)
    const lemons = await addItem(t.app, a.token, 'Lemons', 4)
    await addItem(t.app, a.token, 'Butter', 0)

    const result = await shop(a.token, {
      store: '  Store A ',
      lines: [line(bananas, 6, 149), line(milk, 2, 718), line(eggs, 2, 300)],
    })
    expect(result).toEqual({
      id: expect.any(String),
      byName: 'Sam',
      mine: true,
      store: 'Store A',
      boughtOn: day(),
      got: [
        { itemId: bananas.id, name: 'Bananas', photoUrl: null, quantity: 6, bought: 6 },
        { itemId: milk.id, name: 'Milk', photoUrl: null, quantity: 2, bought: 2 },
        { itemId: eggs.id, name: 'Eggs', photoUrl: null, quantity: 2, bought: 2 },
      ],
      needed: [
        { itemId: eggs.id, name: 'Eggs', photoUrl: null, quantity: 1, bought: 2 },
        { itemId: lemons.id, name: 'Lemons', photoUrl: null, quantity: 4, bought: 0 },
      ],
    })
    expect(await quantities(a.token)).toEqual({ Bananas: 0, Milk: 0, Eggs: 1, Lemons: 4, Butter: 0 })
    expect((await getShop(a.token, result.id)).json()).toEqual(result)
  })

  it('counts the same item twice as one purchase', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 9)
    const result = await shop(a.token, {
      lines: [line(milk, 1, 100), line(milk, 2, 201)],
      added: [{ name: ' MILK ', bought: 1, cents: 99 }],
    })
    expect(result.got).toEqual([{ itemId: milk.id, name: 'Milk', photoUrl: null, quantity: 4, bought: 4 }])
    expect(await quantities(a.token)).toEqual({ Milk: 5 })
    const history = await purchases(a.token, milk.id)
    expect(history.purchases).toEqual([expect.objectContaining({ quantity: 4, unitCents: 100 })])
  })

  it('creates added items with quantity 0, or counts them against an item of that name', async () => {
    const a = await founder(t.app)
    const loaf = await addItem(t.app, a.token, 'Sourdough  Loaf', 3)
    const result = await shop(a.token, {
      added: [
        { name: 'sourdough loaf', bought: 1, cents: 500 },
        { name: ' Kitchen roll ', bought: 2, cents: 301 },
        { name: 'kitchen  ROLL', bought: 1, cents: 0 },
        { name: 'Apples', bought: 1, cents: 50 },
      ],
    })
    const items = (await list(a.token)).items
    expect(items.map((i) => [i.name, i.quantity, i.sectionId])).toEqual([
      ['Sourdough  Loaf', 2, null], ['Kitchen roll', 0, null], ['Apples', 0, null],
    ])
    expect(result.got.map((l) => [l.itemId, l.name, l.quantity])).toEqual([
      [loaf.id, 'Sourdough  Loaf', 1], [items[1]!.id, 'Kitchen roll', 3], [items[2]!.id, 'Apples', 1],
    ])
    expect((await purchases(a.token, items[1]!.id)).best).toMatchObject({ quantity: 3, unitCents: 100 })
  })

  it('counts the same requestId once, also when both arrive together', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 9)
    const same = body({ lines: [line(milk, 2)], added: [{ name: 'Jam', bought: 1, cents: 1 }] })
    const results = await Promise.all(
      Array.from({ length: 4 }, () => call(t.app, a.token, 'POST', '/api/shops', same)),
    )
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 200, 200, 201])
    for (const res of results) expect(res.json()).toEqual(results[0]!.json())
    expect(await quantities(a.token)).toEqual({ Milk: 7, Jam: 0 })
    expect((await purchases(a.token, milk.id)).purchases).toHaveLength(1)

    // Also after the item is gone, and whatever else the second request says.
    await call(t.app, a.token, 'DELETE', `/api/items/${milk.id}`)
    const again = await call(t.app, a.token, 'POST', '/api/shops', same)
    expect(again.statusCode, again.body).toBe(200)
    expect(again.json<Shop>().id).toBe(results[0]!.json<Shop>().id)
  })

  it('keeps a requestId inside its household', async () => {
    const a = await founder(t.app)
    const b = await founder(t.app)
    const requestId = randomUUID()
    const first = await shop(a.token, { requestId, added: [{ name: 'Jam', bought: 1, cents: 1 }] })
    const second = await shop(b.token, { requestId, added: [{ name: 'Tea', bought: 1, cents: 1 }] })
    expect(second.id).not.toBe(first.id)
    expect(second.got.map((l) => l.name)).toEqual(['Tea'])
  })

  it('two shops at once on the same items both count', async () => {
    const a = await founder(t.app)
    const b = await join(a.household.code)
    const milk = await addItem(t.app, a.token, 'Milk', 10)
    const eggs = await addItem(t.app, a.token, 'Eggs', 3)
    const results = await Promise.all([
      post(a.token, { lines: [line(milk, 2), line(eggs, 2)], added: [{ name: 'Jam', bought: 1, cents: 1 }] }),
      post(b.token, { lines: [line(eggs, 2), line(milk, 3)], added: [{ name: 'jam', bought: 1, cents: 1 }] }),
    ])
    expect(results.map((r) => r.statusCode)).toEqual([201, 201])
    expect(await quantities(a.token)).toEqual({ Milk: 5, Eggs: 0, Jam: 0 })
  })

  it('refuses an item that is not the household’s, and changes nothing', async () => {
    const a = await founder(t.app)
    const b = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    const theirs = await addItem(t.app, b.token, 'Tea', 5)
    const removed = await addItem(t.app, a.token, 'Jam', 5)
    await call(t.app, a.token, 'DELETE', `/api/items/${removed.id}`)

    for (const itemId of [theirs.id, removed.id, randomUUID(), 'nonsense']) {
      const requestId = randomUUID()
      const res = await post(a.token, {
        requestId,
        lines: [line(milk, 1, 1, 'milk 1l'), { itemId, bought: 1, cents: 1 }],
        added: [{ name: 'Bread', bought: 1, cents: 1 }],
      })
      expect([res.statusCode, res.json().error], itemId).toEqual([404, {
        code: 'item_gone', message: ITEM_GONE_MESSAGE,
      }])
      // Nothing was kept, so the corrected receipt goes through under the same requestId.
      expect(await quantities(a.token)).toEqual({ Milk: 5 })
      expect((await list(a.token)).receiptNames).toEqual({})
      expect((await purchases(a.token, milk.id)).purchases).toEqual([])
    }
    expect(await quantities(b.token)).toEqual({ Tea: 5 })
  })

  it('accepts a date up to one day ahead, and only real dates', async () => {
    const a = await founder(t.app)
    const added = [{ name: 'Jam', bought: 1, cents: 1 }]
    for (const boughtOn of [day(1), day(-400), '2024-02-29']) {
      expect((await post(a.token, { boughtOn, added })).statusCode, boughtOn).toBe(201)
    }
    for (const boughtOn of [day(2), '2025-02-29', '2025-13-01', '2025-04-31', '0000-01-01', '2025-1-1', 'today', 7]) {
      const res = await post(a.token, { boughtOn, added })
      expect([res.statusCode, res.json().error.message], String(boughtOn)).toEqual([400, SHOP_DATE_MESSAGE])
    }
  })

  it('refuses a date before 2000, such as a year typed as 0026', async () => {
    const a = await founder(t.app)
    const added = [{ name: 'Jam', bought: 1, cents: 1 }]
    for (const boughtOn of ['0026-12-01', '1999-12-31']) {
      const res = await post(a.token, { boughtOn, added })
      expect([res.statusCode, res.json().error.message], boughtOn).toEqual([400, SHOP_DATE_OLD_MESSAGE])
    }
    expect((await post(a.token, { boughtOn: '2000-01-01', added })).statusCode).toBe(201)
  })

  it('refuses a body outside the limits', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    const jam = { name: 'Jam', bought: 1, cents: 1 }
    const bad: Record<string, unknown>[] = [
      {},
      { requestId: 'one', added: [jam] },
      { store: '  ', added: [jam] },
      { store: 'a'.repeat(61), added: [jam] },
      { lines: [line(milk, 0)] },
      { lines: [line(milk, 1000)] },
      { lines: [line(milk, 1.5)] },
      { lines: [line(milk, 1, -1)] },
      { lines: [line(milk, 1, 1_000_001)] },
      { lines: [line(milk, 1, 1.5)] },
      { lines: [line(milk, 1, 1, 'a'.repeat(121))] },
      { added: [{ ...jam, name: ' ' }] },
      { added: [{ ...jam, name: 'a'.repeat(81) }] },
      { added: [{ ...jam, bought: 0 }] },
      { lines: Array(101).fill(line(milk)), added: Array(100).fill(jam) },
    ]
    for (const over of bad) {
      const res = await post(a.token, over)
      expect(res.statusCode, JSON.stringify(over).slice(0, 80)).toBe(400)
    }
    expect((await call(t.app, a.token, 'POST', '/api/shops')).statusCode).toBe(400)
    expect(await quantities(a.token)).toEqual({ Milk: 5 })

    const edges = await shop(a.token, {
      store: 'a'.repeat(60),
      lines: Array(100).fill(line(milk, 999, 1_000_000)),
      added: Array(100).fill(jam),
    })
    expect(edges.got.map((l) => l.quantity)).toEqual([99_900, 100])
  })

  it('is only there for the household, and for people who are signed in', async () => {
    const a = await founder(t.app)
    const b = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    const result = await shop(a.token, { lines: [line(milk)] })
    const alone = await signUp(t.app)
    for (const res of [
      await getShop(b.token, result.id),
      await seen(b.token, result.id),
      await getShop(a.token, randomUUID()),
      await getShop(a.token, 'nonsense'),
      await call(t.app, b.token, 'GET', `/api/items/${milk.id}/purchases`),
    ]) {
      expect([res.statusCode, res.json().error.message]).toEqual([404, NOT_FOUND_MESSAGE])
    }
    expect((await getShop(alone.token, result.id)).statusCode).toBe(409)
    expect((await post(alone.token)).statusCode).toBe(409)
    expect((await call(t.app, null, 'GET', `/api/shops/${result.id}`)).statusCode).toBe(401)
    expect((await call(t.app, null, 'POST', '/api/shops', body())).statusCode).toBe(401)
  })
})

describe('a finished shop', () => {
  it('stays as it was through renames, removals and the shopper leaving', async () => {
    const a = await founder(t.app)
    const b = await join(a.household.code)
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    const eggs = await addItem(t.app, a.token, 'Eggs', 5)
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
    const putPhoto = async (id: string) =>
      (await call(t.app, a.token, 'PUT', `/api/items/${id}/photo`, png, { 'content-type': 'image/png' })).json<Item>()
    const first = await putPhoto(milk.id)

    const result = await shop(b.token, { lines: [line(milk, 2)] })
    expect(result.got[0]!.photoUrl).toBe(first.photoUrl)

    // The picture is the item's picture now; everything else is as it was.
    const second = await putPhoto(milk.id)
    await call(t.app, a.token, 'PATCH', `/api/items/${milk.id}`, { name: 'Oat milk' })
    await call(t.app, a.token, 'POST', `/api/items/${milk.id}/adjust`, { delta: 7 })
    await call(t.app, a.token, 'DELETE', `/api/items/${eggs.id}`)
    await call(t.app, b.token, 'POST', '/api/household/leave')

    const later = (await getShop(a.token, result.id)).json<Shop>()
    expect(later).toEqual({
      ...result,
      byName: 'Jordan',
      mine: false,
      got: [{ ...result.got[0]!, photoUrl: second.photoUrl }],
      needed: [{ ...result.needed[0]!, photoUrl: second.photoUrl }, { ...result.needed[1]!, itemId: null }],
    })
  })

  it('goes with the household', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    const result = await shop(a.token, { lines: [line(milk, 1, 1, 'milk')] })
    await seen(a.token, result.id)
    await call(t.app, a.token, 'POST', '/api/household/leave')
    for (const table of ['shops', 'purchases', 'receipt_names', 'shop_seen']) {
      const column = table === 'purchases' ? 'item_id' : 'household_id'
      const id = table === 'purchases' ? milk.id : a.household.id
      expect(await t.db.query(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [id]), table).toEqual([])
    }
  })
})

describe('news of a shop', () => {
  const news = async (token: string) => (await list(token)).news

  it('tells the others until they have seen it, covering older shops', async () => {
    const a = await founder(t.app)
    const b = await join(a.household.code)
    const c = await join(a.household.code, 'Robin')
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    await addItem(t.app, a.token, 'Eggs', 5)
    expect(await news(a.token)).toBeNull()

    const older = await shop(b.token, { added: [{ name: 'Jam', bought: 1, cents: 1 }] })
    const newer = await shop(b.token, { lines: [line(milk, 5)] })
    expect(await news(a.token)).toEqual({ id: newer.id, byName: 'Jordan', got: 1, needed: 1 })
    expect(await news(b.token)).toBeNull()

    expect((await seen(a.token, newer.id)).statusCode).toBe(204)
    expect(await news(a.token)).toBeNull()
    // Seeing the older one again does not bring the newer one back.
    expect((await seen(a.token, older.id)).statusCode).toBe(204)
    expect(await news(a.token)).toBeNull()
    // One person's seeing is theirs alone.
    expect((await news(c.token))?.id).toBe(newer.id)
    expect((await seen(c.token, older.id)).statusCode).toBe(204)
    expect((await news(c.token))?.id).toBe(newer.id)

    // My own newer shop does not hide anybody else's.
    await shop(c.token, { added: [{ name: 'Tea', bought: 1, cents: 1 }] })
    expect((await news(c.token))?.id).toBe(newer.id)
  })

  it('has nothing from before the person joined, or older than 7 days', async () => {
    const a = await founder(t.app)
    const added = [{ name: 'Jam', bought: 1, cents: 1 }]
    const before = await shop(a.token, { added })
    const b = await join(a.household.code)
    expect(await news(b.token)).toBeNull()

    const after = await shop(a.token, { added })
    expect((await news(b.token))?.id).toBe(after.id)
    const age = (days: number) => t.db.query(
      'UPDATE shops SET created_at = now() - make_interval(days => $2::integer) WHERE id = $1', [after.id, days],
    )
    await t.db.query(`UPDATE users SET joined_at = now() - interval '30 days' WHERE household_id = $1`, [a.household.id])
    await t.db.query(`UPDATE shops SET created_at = now() - interval '20 days' WHERE id = $1`, [before.id])
    await age(6)
    expect((await news(b.token))?.id).toBe(after.id)
    await age(8)
    expect(await news(b.token)).toBeNull()

    // Rejoining starts again.
    await age(0)
    await call(t.app, b.token, 'POST', '/api/household/leave')
    await call(t.app, b.token, 'POST', '/api/household/join', { code: a.household.code })
    expect(await news(b.token)).toBeNull()
  })
})

describe('receipt names', () => {
  it('are kept in the form the matcher looks them up in', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    await shop(a.token, { lines: [line(milk, 1, 1, 'gv whl.mlk 007874235186')] })
    const { items, receiptNames } = await list(a.token)
    expect(receiptNames).toEqual({ 'GV WHL MLK': milk.id })
    const [match] = matchReceipt(
      [{ text: 'GV WHL MLK 007874235186', quantity: null, weighed: false, cents: 348 }], items, receiptNames)
    expect(match!.itemId).toBe(milk.id)
  })

  it('remembers cleaned text for the household, the latest choice winning', async () => {
    const a = await founder(t.app)
    const b = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    const oat = await addItem(t.app, a.token, 'Oat milk', 5)
    await shop(a.token, {
      lines: [line(milk, 1, 1, '  MLK   2%  '), line(oat, 1, 1, '__proto__'), line(oat, 1, 1, '   ')],
    })
    const names = (await list(a.token)).receiptNames
    expect(Object.entries(names).sort()).toEqual([['MLK 2%', milk.id], ['PROTO', oat.id]])
    await shop(a.token, { lines: [line(oat, 1, 1, 'mlk 2%')] })
    expect((await list(a.token)).receiptNames['MLK 2%']).toBe(oat.id)
    expect((await list(b.token)).receiptNames).toEqual({})

    await call(t.app, a.token, 'DELETE', `/api/items/${oat.id}`)
    expect((await list(a.token)).receiptNames).toEqual({})
  })
})

describe('receipt names of new and of wrong items', () => {
  it('remembers what a new item is called on the receipt, also when the household had it', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    await shop(a.token, {
      added: [
        { name: 'Cranberry juice', bought: 1, cents: 399, receiptText: 'cran jce 64z' },
        { name: 'milk', bought: 1, cents: 100, receiptText: 'MLK' }, { name: 'Ice', bought: 1, cents: 100 },
      ],
    })
    const { items, receiptNames } = await list(a.token)
    expect(receiptNames).toEqual({
      'CRAN JCE 64Z': items.find((item) => item.name === 'Cranberry juice')!.id, MLK: milk.id,
    })
  })

  it('remembers a match taken off, until the text is matched again', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 5)
    await shop(a.token, { lines: [line(milk, 1, 1, 'MLK')] })
    await shop(a.token, { lines: [line(milk)], rejected: ['mlk', 'gv mlk', ' '] })
    expect((await list(a.token)).receiptNames).toEqual({ MLK: null, 'GV MLK': null })
    // The choice counts, not the match it took the place of.
    await shop(a.token, { lines: [line(milk, 1, 1, 'MLK')], rejected: ['MLK'] })
    expect((await list(a.token)).receiptNames).toEqual({ MLK: milk.id, 'GV MLK': null })
  })

  it('refuses texts that are too long or too many', async () => {
    const a = await founder(t.app)
    const added = { name: 'Ice', bought: 1, cents: 1 }
    for (const over of [
      { added: [{ ...added, receiptText: 'a'.repeat(121) }] }, { added: [added], rejected: ['a'.repeat(121)] },
      { added: [added], rejected: Array(201).fill('MLK') }, { added: [added], rejected: 'MLK' },
    ]) expect((await post(a.token, over)).statusCode).toBe(400)
  })
})

describe('the history of additions', () => {
  it('counts the items a shop creates, once each, and not those it only counts against', async () => {
    const a = await founder(t.app)
    await addItem(t.app, a.token, 'Sourdough Loaf', 3)
    await shop(a.token, {
      added: [
        { name: 'sourdough  loaf', bought: 1, cents: 500 },
        { name: 'Kitchen roll', bought: 2, cents: 300 },
        { name: 'kitchen  ROLL', bought: 1, cents: 0 },
      ],
    })
    const rows = await t.db.query<{ key: string; name: string; count: number }>(
      `SELECT a.key, a.name, a.count FROM additions a JOIN users u ON u.household_id = a.household_id
       WHERE u.id = $1 ORDER BY a.key`, [a.user.id])
    expect(rows).toEqual([
      { key: 'kitchen roll', name: 'Kitchen roll', count: 1 },
      { key: 'sourdough loaf', name: 'Sourdough Loaf', count: 1 },
    ])
  })
})

describe('past purchases', () => {
  it('are empty for an item never bought', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token)
    expect(await purchases(a.token, milk.id)).toEqual({ best: null, last: null, purchases: [] })
  })

  it('never call a free purchase the best price', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 999)
    const buy = (store: string, cents: number) => shop(a.token, { store, lines: [line(milk, 1, cents)] })
    await buy('Free', 0)
    let history = await purchases(a.token, milk.id)
    expect(history.best).toBeNull()
    expect(history.last).toMatchObject({ store: 'Free', unitCents: 0 })
    expect(history.purchases).toHaveLength(1)

    await buy('Paid', 150)
    await buy('Free again', 0)
    history = await purchases(a.token, milk.id)
    expect(history.best).toMatchObject({ store: 'Paid', unitCents: 150 })
    expect(history.purchases.map((one) => one.store)).toEqual(['Free again', 'Paid', 'Free'])
  })

  it('are newest first, at most 50, with the best price over all of them', async () => {
    const a = await founder(t.app)
    const milk = await addItem(t.app, a.token, 'Milk', 999)
    const buy = (store: string, boughtOn: string, cents: number, bought = 1) =>
      shop(a.token, { store, boughtOn, lines: [line(milk, bought, cents)] })
    await buy('Cheap, long ago', '2024-01-01', 239, 2) // 119.5 rounds to 120
    await buy('As cheap, later', '2024-01-02', 120)
    for (let i = 0; i < 49; i++) await buy('Usual', '2025-06-01', 150)
    await buy('Today', day(), 149)
    // Typed in last, but bought before today's.
    await buy('Old receipt', '2025-01-01', 165)

    const history = await purchases(a.token, milk.id)
    expect(history.purchases).toHaveLength(50)
    expect(history.purchases[0]).toEqual({
      id: expect.any(String), store: 'Today', boughtOn: day(), quantity: 1, unitCents: 149,
    })
    expect(history.last).toEqual(history.purchases[0])
    expect(history.best).toMatchObject({ store: 'As cheap, later', unitCents: 120 })
    expect(history.purchases.at(-1)!.store).toBe('Usual')

    await buy('Cheapest', '2024-01-03', 100)
    expect((await purchases(a.token, milk.id)).best).toMatchObject({ store: 'Cheapest', unitCents: 100 })
  })
})
