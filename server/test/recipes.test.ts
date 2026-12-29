import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MAX_PHOTO_BYTES } from '../../shared/rules.js'
import type { Recipe } from '../../shared/types.js'
import { openDb } from '../db.js'
import { call, founder, signUp, startApp, type TestApp } from './helpers.js'

let t: TestApp
beforeAll(async () => { t = await startApp() })
afterAll(async () => { await t.close() })

const content = (over: Record<string, unknown> = {}) => ({
  name: 'Soup', ingredients: [{ name: 'Leeks', amount: '2' }, { name: 'Salt', amount: '' }], steps: ['Boil.'], ...over,
})
const create = (token: string, over: Record<string, unknown> = {}) =>
  call(t.app, token, 'POST', '/api/recipes', { requestId: randomUUID(), ...content(over) })
async function made(token: string, over: Record<string, unknown> = {}) {
  const res = await create(token, over)
  expect(res.statusCode, res.body).toBe(201)
  return res.json<Recipe>()
}
const all = async (token: string) => (await call(t.app, token, 'GET', '/api/recipes')).json<{ recipes: Recipe[] }>().recipes
const put = (token: string, id: string, version: number, over: Record<string, unknown> = {}) =>
  call(t.app, token, 'PUT', `/api/recipes/${id}`, { version, ...content(over) })
const remove = (token: string, id: string) => call(t.app, token, 'DELETE', `/api/recipes/${id}`)
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
const sendPhoto = (token: string, id: string, bytes: Buffer = png, type = 'image/png') =>
  call(t.app, token, 'PUT', `/api/recipes/${id}/photo`, bytes, { 'content-type': type })
const error = (res: { statusCode: number; json(): { error: { code: string; message: string } } }) =>
  [res.statusCode, res.json().error.code, res.json().error.message]

async function join(code: string) {
  const person = await signUp(t.app, 'Jordan')
  expect((await call(t.app, person.token, 'POST', '/api/household/join', { code })).statusCode).toBe(200)
  return person
}

describe('recipes', () => {
  it('are saved trimmed, listed by name, and seen by the others', async () => {
    const a = await founder(t.app)
    const b = await join(a.household.code)
    const soup = await made(a.token, { name: '  soup ' })
    expect(soup).toEqual({ ...content({ name: 'soup' }), id: expect.any(String), photoUrl: null, version: 1 })
    await made(a.token, { name: 'Apple pie', steps: [] })
    expect((await all(b.token)).map((one) => one.name)).toEqual(['Apple pie', 'soup'])
  })

  it('refuses what is over the limits, with a sentence', async () => {
    const a = await founder(t.app)
    for (const [over, message] of [
      [{ name: '' }, 'The recipe name must be 1 to 80 characters.'],
      [{ ingredients: [] }, 'A recipe needs 1 to 50 ingredients.'],
      [{ ingredients: [{ name: 'a', amount: 'x'.repeat(21) }] }, 'An amount can be up to 20 characters.'],
      [{ steps: Array(51).fill('a') }, 'A recipe can have up to 50 steps.'],
    ] as const) expect(error(await create(a.token, over))).toEqual([400, 'invalid', message])
    expect((await call(t.app, a.token, 'POST', '/api/recipes', content())).statusCode).toBe(400)
    expect(await all(a.token)).toEqual([])
  })

  it('counts a request sent twice once', async () => {
    const a = await founder(t.app)
    const body = { requestId: randomUUID(), ...content() }
    const [one, two] = await Promise.all([0, 1].map(() => call(t.app, a.token, 'POST', '/api/recipes', body)))
    expect([one!.statusCode, two!.statusCode].sort()).toEqual([200, 201])
    expect(one!.json()).toEqual(two!.json())
    expect(await all(a.token)).toHaveLength(1)
  })

  it('does not bring a removed recipe back when its request is sent again', async () => {
    const a = await founder(t.app)
    const body = { requestId: randomUUID(), ...content() }
    const soup = (await call(t.app, a.token, 'POST', '/api/recipes', body)).json<Recipe>()
    expect((await sendPhoto(a.token, soup.id)).statusCode).toBe(200)
    expect((await remove(a.token, soup.id)).statusCode).toBe(204)
    const again = await call(t.app, a.token, 'POST', '/api/recipes', body)
    expect(error(again)).toEqual([404, 'removed', 'This recipe was removed.'])
    expect(await all(a.token)).toEqual([])
    const photos = await t.db.query('SELECT 1 FROM recipe_photos WHERE recipe_id = $1', [soup.id])
    expect(photos).toEqual([])
    for (const res of [await remove(a.token, soup.id), await put(a.token, soup.id, 1), await sendPhoto(a.token, soup.id),
      await call(t.app, a.token, 'GET', `/api/recipes/${soup.id}/photo`)]) expect(res.statusCode).toBe(404)
  })

  it('saves over the version it was read at only', async () => {
    const a = await founder(t.app)
    const soup = await made(a.token)
    const changed = await put(a.token, soup.id, 1, { name: 'Leek soup' })
    expect(changed.json()).toMatchObject({ name: 'Leek soup', version: 2 })
    expect(error(await put(a.token, soup.id, 1, { name: 'Other' }))).toEqual(
      [409, 'changed', 'Someone else changed this recipe while you were editing it.'])
    expect((await all(a.token))[0]).toMatchObject({ name: 'Leek soup', version: 2 })
    // The answer to the save was lost, and it is sent again.
    const again = await put(a.token, soup.id, 1, { name: 'Leek soup' })
    expect([again.statusCode, again.json().version]).toEqual([200, 2])
    expect((await put(a.token, soup.id, 'two' as unknown as number)).statusCode).toBe(400)
  })

  it('of one household do not exist in another', async () => {
    const a = await founder(t.app)
    const b = await founder(t.app)
    const body = { requestId: randomUUID(), ...content() }
    const soup = (await call(t.app, a.token, 'POST', '/api/recipes', body)).json<Recipe>()
    await sendPhoto(a.token, soup.id)
    for (const res of [
      await put(b.token, soup.id, 1), await remove(b.token, soup.id), await sendPhoto(b.token, soup.id),
      await call(t.app, b.token, 'GET', `/api/recipes/${soup.id}/photo`),
      await remove(a.token, 'soup'), await put(a.token, randomUUID(), 1),
    ]) expect(res.statusCode).toBe(404)
    expect(await all(b.token)).toEqual([])
    // The same request id in another household is another request.
    expect((await call(t.app, b.token, 'POST', '/api/recipes', body)).statusCode).toBe(201)
    expect((await all(a.token))[0]).toMatchObject({ version: 1, photoUrl: `/api/recipes/${soup.id}/photo?v=1` })
    expect((await call(t.app, null, 'GET', '/api/recipes')).statusCode).toBe(401)
  })

  it('keeps a photo as items do, without changing the version', async () => {
    const a = await founder(t.app)
    const soup = await made(a.token)
    expect((await sendPhoto(a.token, soup.id)).json()).toMatchObject(
      { version: 1, photoUrl: `/api/recipes/${soup.id}/photo?v=1` })
    expect((await sendPhoto(a.token, soup.id)).json().photoUrl).toBe(`/api/recipes/${soup.id}/photo?v=2`)
    const got = await call(t.app, a.token, 'GET', `/api/recipes/${soup.id}/photo?v=2`)
    expect(got.rawPayload).toEqual(png)
    expect(got.headers['content-type']).toBe('image/png')
    expect(got.headers['x-content-type-options']).toBe('nosniff')
    expect(got.headers['cache-control']).toContain('immutable')
    expect((await call(t.app, a.token, 'GET', `/api/recipes/${soup.id}/photo?v=1`)).headers['cache-control'])
      .toBe('private, no-cache')
    expect(error(await sendPhoto(a.token, soup.id, Buffer.from('text'))))
      .toEqual([400, 'bad_photo', 'Choose a JPEG, PNG or WebP picture.'])
    expect((await sendPhoto(a.token, soup.id, Buffer.concat([png, Buffer.alloc(MAX_PHOTO_BYTES)]))).statusCode)
      .toBe(413)
  })

  it('are at most 200 to a household, also when sent at once', async () => {
    const a = await founder(t.app)
    await t.db.query(
      `INSERT INTO recipes (household_id, request_id, name, ingredients, steps)
       SELECT $1, gen_random_uuid(), 'R' || n, '[]', '[]' FROM generate_series(1, 198) n`,
      [a.household.id])
    const results = await Promise.all(Array.from({ length: 5 }, () => create(a.token)))
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 201, 409, 409, 409])
    const full = results.find((r) => r.statusCode === 409)!
    expect(error(full)).toEqual([409, 'recipes_full', 'A household can have up to 200 recipes. Remove one first.'])
    // Removing one makes room.
    await remove(a.token, (await all(a.token))[0]!.id)
    expect((await create(a.token)).statusCode).toBe(201)
  })

  it('keeps the section an item had, for every name the household has added', async () => {
    const a = await founder(t.app)
    const section = (await call(t.app, a.token, 'POST', '/api/sections', { name: 'Pantry' })).json().id
    await call(t.app, a.token, 'POST', '/api/items', { name: 'Flour', quantity: 1, sectionId: section })
    for (let n = 0; n < 31; n++) {
      for (let twice = 0; twice < 2; twice++) {
        await call(t.app, a.token, 'POST', '/api/items', { name: `Item ${n}`, quantity: 1, sectionId: null })
      }
    }
    const res = await call(t.app, a.token, 'GET', '/api/additions/all')
    expect(res.json().additions).toHaveLength(32)
    expect(res.json().additions).toContainEqual({ name: 'Flour', sectionId: section })
  })

  it('has tables that can be made again on every start', async () => {
    const db = await openDb()
    const { readFile } = await import('node:fs/promises')
    const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8')
    for (const statement of schema.split(/;\s*$/m).filter((one) => /recipe/.test(one))) await db.query(statement)
    await db.close()
  })
})

describe('a poll with nothing new', () => {
  it('is answered 304 with no body, until something changes', async () => {
    const a = await founder(t.app)
    await made(a.token)
    const get = (tag?: string) => call(t.app, a.token, 'GET', '/api/recipes', undefined, tag ? { 'if-none-match': tag } : {})
    const first = await get()
    const tag = first.headers.etag as string
    expect(tag).toBeTruthy()
    for (const sent of [tag, `W/${tag}`]) {
      const again = await get(sent)
      expect([again.statusCode, again.body]).toEqual([304, ''])
    }
    await made(a.token, { name: 'Stew' })
    const changed = await get(tag)
    expect(changed.statusCode).toBe(200)
    expect(changed.json().recipes).toHaveLength(2)
    expect(changed.headers.etag).not.toBe(tag)
  })
})

describe('half a character', () => {
  it('is refused with a sentence everywhere a name is typed, not answered 500', async () => {
    const a = await founder(t.app)
    const bad = 'x\ud83c'
    const send = (url: string, body: object) => call(t.app, a.token, 'POST', url, body)
    for (const res of [
      await create(a.token, { name: bad }),
      await create(a.token, { steps: [bad] }),
      await send('/api/items', { name: bad, quantity: 1, sectionId: null }),
      await send('/api/sections', { name: bad }),
      await send('/api/shops', {
        requestId: randomUUID(), store: bad, boughtOn: '2026-01-05', lines: [], added: [{ name: 'Ice', bought: 1, cents: 1 }],
      }),
      await call(t.app, (await signUp(t.app)).token, 'POST', '/api/household', { name: bad }),
    ]) expect(res.statusCode, res.body).toBe(400)
  })
})
