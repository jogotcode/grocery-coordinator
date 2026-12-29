import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Item, ListData, Section } from '../../shared/types.js'
import { addItem, call, founder, signUp, startApp, type TestApp } from './helpers.js'

let t: TestApp
beforeAll(async () => { t = await startApp() })
afterAll(async () => { await t.close() })

const adjust = (token: string, id: string, delta: unknown) =>
  call(t.app, token, 'POST', `/api/items/${id}/adjust`, { delta })
const putPhoto = (token: string, id: string, bytes: Buffer, type = 'image/png') =>
  call(t.app, token, 'PUT', `/api/items/${id}/photo`, bytes, { 'content-type': type })
const list = async (token: string) => (await call(t.app, token, 'GET', '/api/list')).json<ListData>()
const section = async (token: string, name: string) =>
  (await call(t.app, token, 'POST', '/api/sections', { name })).json<Section>()

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const webp = Buffer.from('RIFF\x04\x00\x00\x00WEBPxxxx', 'latin1')

describe('items', () => {
  it('add, rename, move and remove', async () => {
    const a = await founder(t.app)
    const fruit = await section(a.token, 'Fruit')
    const res = await call(t.app, a.token, 'POST', '/api/items', { name: ' Bananas ', quantity: 2, sectionId: fruit.id })
    expect(res.statusCode).toBe(201)
    const item = res.json<Item>()
    expect(item).toEqual({ id: expect.any(String), name: 'Bananas', quantity: 2, sectionId: fruit.id, photoUrl: null })
    const second = await addItem(t.app, a.token, 'Milk')
    expect(await list(a.token)).toEqual({
      sections: [fruit], items: [item, second], news: null, receiptNames: {},
    })

    const renamed = await call(t.app, a.token, 'PATCH', `/api/items/${item.id}`, { name: 'Plantains' })
    expect(renamed.json()).toEqual({ ...item, name: 'Plantains' })
    const moved = await call(t.app, a.token, 'PATCH', `/api/items/${item.id}`, { sectionId: null })
    expect(moved.json()).toEqual({ ...item, name: 'Plantains', sectionId: null })

    expect((await call(t.app, a.token, 'DELETE', `/api/items/${item.id}`)).statusCode).toBe(204)
    expect((await call(t.app, a.token, 'DELETE', `/api/items/${item.id}`)).statusCode).toBe(404)
    expect((await list(a.token)).items).toEqual([second])
  })

  it('section names are reused ignoring case', async () => {
    const a = await founder(t.app)
    const first = await call(t.app, a.token, 'POST', '/api/sections', { name: 'Fruit' })
    expect(first.statusCode).toBe(201)
    const again = await call(t.app, a.token, 'POST', '/api/sections', { name: '  fRUIT ' })
    expect(again.statusCode).toBe(200)
    expect(again.json()).toEqual(first.json())
    expect((await list(a.token)).sections).toEqual([first.json()])

    const other = await founder(t.app)
    expect((await call(t.app, other.token, 'POST', '/api/sections', { name: 'fruit' })).statusCode).toBe(201)
  })

  it('refuses a section called "No section", ignoring case', async () => {
    const a = await founder(t.app)
    for (const name of ['No section', ' NO  SECTION ']) {
      const res = await call(t.app, a.token, 'POST', '/api/sections', { name })
      expect([res.statusCode, res.json().error], name).toEqual([400, {
        code: 'invalid', message: 'Items without a section are already under "No section". Choose another name.',
      }])
    }
    expect((await list(a.token)).sections).toEqual([])
  })

  it('refuses out-of-range names, quantities and deltas', async () => {
    const a = await founder(t.app)
    const item = await addItem(t.app, a.token)
    const bad = [
      call(t.app, a.token, 'POST', '/api/items', { name: '  ', quantity: 1, sectionId: null }),
      call(t.app, a.token, 'POST', '/api/items', { name: 'a'.repeat(81), quantity: 1, sectionId: null }),
      call(t.app, a.token, 'POST', '/api/items', { name: 'Eggs', quantity: 1000, sectionId: null }),
      call(t.app, a.token, 'POST', '/api/items', { name: 'Eggs', quantity: -1, sectionId: null }),
      call(t.app, a.token, 'POST', '/api/items', { name: 'Eggs', quantity: 1.5, sectionId: null }),
      call(t.app, a.token, 'POST', '/api/sections', { name: 'a'.repeat(41) }),
      call(t.app, a.token, 'PATCH', `/api/items/${item.id}`, { name: '' }),
      adjust(a.token, item.id, 0),
      adjust(a.token, item.id, 1000),
      adjust(a.token, item.id, -1000),
      adjust(a.token, item.id, 0.5),
      adjust(a.token, item.id, '1'),
    ]
    for (const res of await Promise.all(bad)) expect(res.statusCode, res.body).toBe(400)
    expect((await list(a.token)).items).toEqual([item])
  })

  it('ten parallel adjusts all count', async () => {
    const a = await founder(t.app)
    const item = await addItem(t.app, a.token, 'Bananas', 1)
    const results = await Promise.all(Array.from({ length: 10 }, () => adjust(a.token, item.id, 1)))
    expect(results.map((r) => r.statusCode)).toEqual(Array(10).fill(200))
    expect((await list(a.token)).items[0]!.quantity).toBe(11)
  })

  it('adjust stops at 0 and 999', async () => {
    const a = await founder(t.app)
    const item = await addItem(t.app, a.token, 'Bananas', 2)
    expect((await adjust(a.token, item.id, -5)).json().quantity).toBe(0)
    expect((await adjust(a.token, item.id, -1)).json().quantity).toBe(0)
    expect((await adjust(a.token, item.id, 998)).json().quantity).toBe(998)
    expect((await adjust(a.token, item.id, 999)).json().quantity).toBe(999)
    expect((await list(a.token)).items).toHaveLength(1)
  })

  it('another household cannot read or change an item', async () => {
    const a = await founder(t.app)
    const b = await founder(t.app)
    const theirs = await addItem(t.app, a.token)
    const theirSection = await section(a.token, 'Fruit')
    await putPhoto(a.token, theirs.id, png)
    const mine = await addItem(t.app, b.token, 'Milk')

    const url = `/api/items/${theirs.id}`
    const attempts = [
      call(t.app, b.token, 'PATCH', url, { name: 'Mine now' }),
      call(t.app, b.token, 'PATCH', url, {}),
      adjust(b.token, theirs.id, 1),
      call(t.app, b.token, 'DELETE', url),
      call(t.app, b.token, 'GET', `${url}/photo?v=1`),
      putPhoto(b.token, theirs.id, jpeg, 'image/jpeg'),
      call(t.app, b.token, 'POST', '/api/items', { name: 'Eggs', quantity: 1, sectionId: theirSection.id }),
      call(t.app, b.token, 'PATCH', `/api/items/${mine.id}`, { sectionId: theirSection.id }),
      call(t.app, b.token, 'PATCH', '/api/items/not-an-id', { name: 'x' }),
      call(t.app, b.token, 'POST', '/api/items', { name: 'Eggs', quantity: 1, sectionId: 'not-an-id' }),
    ]
    for (const res of await Promise.all(attempts)) {
      expect(res.statusCode, res.body).toBe(404)
      expect(res.json().error.code).toBe('not_found')
    }
    expect((await list(a.token)).items).toEqual([{ ...theirs, photoUrl: `${url}/photo?v=1` }])
    expect(await list(b.token)).toEqual({ sections: [], items: [mine], news: null, receiptNames: {} })
    expect((await call(t.app, a.token, 'GET', `${url}/photo?v=1`)).rawPayload).toEqual(png)
  })

  it('a person without a household gets 409 from list routes', async () => {
    const a = await founder(t.app)
    const item = await addItem(t.app, a.token)
    const loner = await signUp(t.app)
    for (const res of [await adjust(loner.token, item.id, 1), await call(t.app, loner.token, 'GET', `/api/items/${item.id}/photo`)]) {
      expect(res.statusCode).toBe(409)
      expect(res.json().error.code).toBe('no_household')
    }
  })
})

describe('photos', () => {
  it('photo round trip', async () => {
    const a = await founder(t.app)
    const item = await addItem(t.app, a.token)
    expect((await call(t.app, a.token, 'GET', `/api/items/${item.id}/photo`)).statusCode).toBe(404)

    const urls: string[] = []
    for (const [bytes, type] of [[png, 'image/png'], [jpeg, 'image/jpeg'], [webp, 'image/webp']] as const) {
      const res = await putPhoto(a.token, item.id, bytes, type)
      expect(res.statusCode, res.body).toBe(200)
      const url = res.json<Item>().photoUrl!
      urls.push(url)
      const got = await t.app.inject({ url, cookies: { session: a.token } })
      expect(got.statusCode).toBe(200)
      expect(got.rawPayload).toEqual(bytes)
      expect(got.headers['content-type']).toBe(type)
      expect(got.headers['x-content-type-options']).toBe('nosniff')
      expect(got.headers['cache-control']).toBe('private, max-age=31536000, immutable')
    }
    // Only the address that names the current version may be kept.
    for (const url of [urls[0]!, urls[2]!.split('?')[0]!, `${urls[2]!}9`]) {
      const got = await t.app.inject({ url, cookies: { session: a.token } })
      expect(got.headers['cache-control'], url).toBe('private, no-cache')
    }
    expect(new Set(urls).size).toBe(3)
    expect((await list(a.token)).items[0]!.photoUrl).toBe(urls[2])
    expect((await t.app.inject({ url: urls[2]! })).statusCode).toBe(401)
    expect((await call(t.app, a.token, 'DELETE', `/api/items/${item.id}`)).statusCode).toBe(204)
    expect(await t.db.query('SELECT 1 FROM item_photos WHERE item_id = $1', [item.id])).toEqual([])
  })

  it('text sent as image/png is 400', async () => {
    const a = await founder(t.app)
    const item = await addItem(t.app, a.token)
    for (const [bytes, type] of [[Buffer.from('hello'), 'image/png'], [png, 'image/jpeg'], [Buffer.alloc(0), 'image/webp']] as const) {
      const res = await putPhoto(a.token, item.id, bytes, type)
      expect(res.statusCode).toBe(400)
      expect(res.json().error.code).toBe('bad_photo')
    }
    expect((await putPhoto(a.token, item.id, png, 'image/gif')).statusCode).toBe(415)
  })

  it('over 1 MB is 413', async () => {
    const a = await founder(t.app)
    const item = await addItem(t.app, a.token)
    const exact = Buffer.concat([png, Buffer.alloc(1024 * 1024 - png.length)])
    expect((await putPhoto(a.token, item.id, exact)).statusCode).toBe(200)
    const res = await putPhoto(a.token, item.id, Buffer.concat([exact, Buffer.from([0])]))
    expect(res.statusCode).toBe(413)
    expect(res.json()).toEqual({ error: { code: 'too_large', message: expect.any(String) } })
  })
})
