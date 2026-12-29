import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addItem, call, founder, signUp, startApp, type TestApp } from './helpers.js'

let t: TestApp
beforeAll(async () => { t = await startApp() })
afterAll(async () => { await t.close() })

const join = (token: string, code: string) => call(t.app, token, 'POST', '/api/household/join', { code })

describe('households', () => {
  it('starting one gives a six-character code and makes the caller founder', async () => {
    const a = await founder(t.app, '  The Parks ')
    expect(a.household).toEqual({
      id: expect.any(String),
      name: 'The Parks',
      code: expect.stringMatching(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/),
      members: [{ id: a.user.id, name: 'Sam', joinedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/), isFounder: true }],
    })
    const again = await call(t.app, a.token, 'POST', '/api/household', { name: 'Second' })
    expect(again.statusCode).toBe(409)
    expect(again.json().error.code).toBe('already_in_household')
  })

  it('code works in lower case with spaces and dashes', async () => {
    const a = await founder(t.app)
    const code = a.household.code.toLowerCase()
    const typed = ` ${code.slice(0, 3)}-${code.slice(3)} `

    const invite = await call(t.app, null, 'GET', `/api/invites/${encodeURIComponent(typed)}`)
    expect(invite.statusCode).toBe(200)
    expect(invite.json()).toEqual({ householdName: 'Home' })

    const b = await signUp(t.app, 'Ben')
    const res = await join(b.token, typed)
    expect(res.statusCode).toBe(200)
    expect(res.json().household.id).toBe(a.household.id)
    expect(res.json().household.members.map((m: { name: string; isFounder: boolean }) => [m.name, m.isFounder]))
      .toEqual([['Sam', true], ['Ben', false]])
  })

  it('an unknown code is 404', async () => {
    const b = await signUp(t.app)
    for (const res of [await join(b.token, 'ZZZZZ0'), await call(t.app, null, 'GET', '/api/invites/ZZZZZ0')]) {
      expect(res.statusCode).toBe(404)
      expect(res.json().error.code).toBe('bad_code')
    }
  })

  it('joining a second household is 409', async () => {
    const a = await founder(t.app)
    const c = await founder(t.app)
    const res = await join(a.token, c.household.code)
    expect(res.statusCode).toBe(409)
    expect(res.json().error.code).toBe('already_in_household')
  })

  it('joining the same one twice is 200 and keeps one membership', async () => {
    const a = await founder(t.app)
    const b = await signUp(t.app)
    expect((await join(b.token, a.household.code)).statusCode).toBe(200)
    const again = await join(b.token, a.household.code)
    expect(again.statusCode).toBe(200)
    expect(again.json().household.members).toHaveLength(2)
  })

  it('first of two leaving keeps it', async () => {
    const a = await founder(t.app)
    const b = await signUp(t.app)
    await join(b.token, a.household.code)
    await addItem(t.app, a.token)

    expect((await call(t.app, a.token, 'POST', '/api/household/leave')).statusCode).toBe(204)
    expect((await call(t.app, a.token, 'GET', '/api/me')).json().household).toBeNull()
    const list = await call(t.app, a.token, 'GET', '/api/list')
    expect(list.statusCode).toBe(409)
    expect(list.json().error.code).toBe('no_household')
    expect((await call(t.app, b.token, 'GET', '/api/list')).json().items).toHaveLength(1)
    expect((await call(t.app, b.token, 'GET', '/api/me')).json().household.members).toHaveLength(1)
  })

  it('last member leaving deletes the household', async () => {
    const a = await founder(t.app)
    await addItem(t.app, a.token)
    expect((await call(t.app, a.token, 'POST', '/api/household/leave')).statusCode).toBe(204)
    expect((await call(t.app, null, 'GET', `/api/invites/${a.household.code}`)).statusCode).toBe(404)
    expect(await t.db.query('SELECT 1 FROM items WHERE household_id = $1', [a.household.id])).toEqual([])
  })

  it('household routes need a sign-in', async () => {
    for (const [method, url] of [
      ['POST', '/api/household'], ['POST', '/api/household/join'], ['POST', '/api/household/leave'],
      ['GET', '/api/list'], ['POST', '/api/sections'], ['POST', '/api/items'],
    ] as const) {
      const res = await call(t.app, null, method, url)
      expect(res.statusCode, url).toBe(401)
    }
  })
})
