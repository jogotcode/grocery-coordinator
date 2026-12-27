import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../app.js'
import { call, founder, signUp, startApp, type TestApp } from './helpers.js'

let t: TestApp
beforeAll(async () => { t = await startApp() })
afterAll(async () => { await t.close() })

const account = { name: 'Dana', email: 'dana@example.com', password: 'password123' }

describe('accounts', () => {
  it('sign up, me, sign out', async () => {
    const res = await call(t.app, null, 'POST', '/api/auth/signup', {
      name: '  Dana  ', email: ' Dana@Example.com ', password: 'password123',
    })
    expect(res.statusCode).toBe(201)
    const { token, user, household } = res.json()
    expect(user).toEqual({ id: expect.any(String), name: 'Dana', email: 'dana@example.com' })
    expect(household).toBeNull()
    const cookie = res.cookies.find((c) => c.name === 'session')!
    expect(cookie).toMatchObject({ value: token, httpOnly: true, sameSite: 'Lax', path: '/' })
    expect(cookie.secure).toBeFalsy()

    const asCookie = await t.app.inject({ url: '/api/me', cookies: { session: token } })
    expect(asCookie.statusCode).toBe(200)
    expect(asCookie.json()).toEqual({ user, household: null })
    expect((await call(t.app, token, 'GET', '/api/me')).statusCode).toBe(200)

    const out = await call(t.app, token, 'POST', '/api/auth/signout')
    expect(out.statusCode).toBe(204)
    expect(out.cookies.find((c) => c.name === 'session')?.value).toBe('')
    const after = await t.app.inject({ url: '/api/me', cookies: { session: token } })
    expect(after.statusCode).toBe(401)
    expect(after.json().error.code).toBe('signed_out')
    expect((await call(t.app, token, 'GET', '/api/me')).statusCode).toBe(401)
  })

  it('sign in returns a working token and stores no secrets in the clear', async () => {
    const res = await call(t.app, null, 'POST', '/api/auth/signin', {
      email: 'DANA@example.com', password: 'password123',
    })
    expect(res.statusCode).toBe(200)
    expect((await call(t.app, res.json().token, 'GET', '/api/me')).statusCode).toBe(200)
    const stored = JSON.stringify([
      await t.db.query('SELECT * FROM users'),
      await t.db.query('SELECT * FROM sessions'),
    ])
    expect(stored).not.toContain('password123')
    expect(stored).not.toContain(res.json().token)
  })

  it('an expired session is signed out', async () => {
    const { token, user } = await signUp(t.app)
    await t.db.query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1`, [user.id])
    expect((await call(t.app, token, 'GET', '/api/me')).statusCode).toBe(401)
  })

  it('duplicate email ignoring case is 409', async () => {
    const res = await call(t.app, null, 'POST', '/api/auth/signup', { ...account, email: 'DANA@EXAMPLE.COM' })
    expect(res.statusCode).toBe(409)
    expect(res.json().error.code).toBe('email_taken')
  })

  it('wrong password and unknown email give the same 401 body', async () => {
    const wrong = await call(t.app, null, 'POST', '/api/auth/signin', { email: account.email, password: 'nope-nope' })
    const unknown = await call(t.app, null, 'POST', '/api/auth/signin', { email: 'who@example.com', password: 'nope-nope' })
    expect(wrong.statusCode).toBe(401)
    expect(unknown.statusCode).toBe(401)
    expect(wrong.json()).toEqual(unknown.json())
    expect(wrong.json().error.code).toBe('bad_credentials')
  })

  it('short password is 400', async () => {
    const res = await call(t.app, null, 'POST', '/api/auth/signup', { ...account, email: 'b@example.com', password: 'short12' })
    expect(res.statusCode).toBe(400)
    expect(res.json()).toEqual({ error: { code: 'invalid', message: expect.stringContaining('8') } })
  })

  it('bad bodies and unknown routes use the error shape', async () => {
    for (const body of [{ ...account, name: '   ' }, { ...account, name: 'a'.repeat(61) },
      { ...account, email: 'not-an-email' }, { ...account, name: 'a\u0000b' }]) {
      const res = await call(t.app, null, 'POST', '/api/auth/signup', body)
      expect(res.statusCode).toBe(400)
      expect(res.json().error.message).toEqual(expect.any(String))
    }
    const garbled = await call(t.app, null, 'POST', '/api/auth/signup', '{nope', { 'content-type': 'application/json' })
    expect(garbled.statusCode).toBe(400)
    expect(garbled.json().error.code).toBe('bad_request')
    const text = await call(t.app, null, 'POST', '/api/auth/signin', '{}', { 'content-type': 'text/plain' })
    expect(text.statusCode).toBe(415)
    const missing = await call(t.app, null, 'GET', '/api/nothing')
    expect(missing.statusCode).toBe(404)
    expect(missing.json().error.code).toBe('not_found')
  })
})

describe('cross-origin writes', () => {
  it('cross-origin cookie write is 403, the same write with bearer is allowed', async () => {
    const { token } = await founder(t.app)
    const headers = { origin: 'https://evil.example', host: 'grocery.example' }
    const write = { method: 'POST', url: '/api/sections', payload: { name: 'Fruit' } } as const

    const blocked = await t.app.inject({ ...write, headers, cookies: { session: token } })
    expect(blocked.statusCode).toBe(403)
    expect(blocked.json().error.code).toBe('bad_origin')

    const opaque = await t.app.inject({ ...write, headers: { ...headers, origin: 'null' }, cookies: { session: token } })
    expect(opaque.statusCode).toBe(403)

    const same = await t.app.inject({
      ...write, headers: { ...headers, origin: 'https://grocery.example' }, cookies: { session: token },
    })
    expect(same.statusCode).toBe(201)

    const bearer = await call(t.app, token, 'POST', '/api/sections', { name: 'Dairy' }, headers)
    expect(bearer.statusCode).toBe(201)
  })
})

describe('rate limits', () => {
  let limited: TestApp
  beforeAll(async () => { limited = await startApp({ rateLimit: true }) })
  afterAll(async () => { await limited.close() })

  it('eleventh sign-in in a minute is 429', async () => {
    const attempt = () => call(limited.app, null, 'POST', '/api/auth/signin', { email: 'x@example.com', password: 'password123' })
    for (let i = 0; i < 10; i++) expect((await attempt()).statusCode).toBe(401)
    const res = await attempt()
    expect(res.statusCode).toBe(429)
    expect(res.json()).toEqual({ error: { code: 'slow_down', message: expect.any(String) } })
  })

  it('behind a proxy each visitor has their own limit, and cannot forge another', async () => {
    const app = await buildApp({ db: limited.db, trustProxy: true })
    const from = async (forwarded: string) => (await call(app, null, 'POST', '/api/auth/signin',
      { email: 'x@example.com', password: 'password123' }, { 'x-forwarded-for': forwarded })).statusCode
    // The last address is the one our proxy added; the ones before it come from the visitor.
    for (let i = 0; i < 10; i++) expect(await from(`10.0.0.${i}, 203.0.113.1`)).toBe(401)
    expect(await from('10.9.9.9, 203.0.113.1')).toBe(429)
    expect(await from('203.0.113.2')).toBe(401)
    await app.close()
  })

  it('invite lookup has no unlimited HEAD twin', async () => {
    const res = await call(limited.app, null, 'HEAD', '/api/invites/ABCDEF')
    expect(res.headers['x-ratelimit-limit']).toBeUndefined()
    expect(res.statusCode).toBe(404)
    expect((await call(t.app, null, 'HEAD', `/api/invites/${(await founder(t.app)).household.code}`)).statusCode).toBe(404)
  })

  it('sign-up, join and invite lookup are limited too', async () => {
    const { token } = await signUp(limited.app)
    for (const [method, url] of [['POST', '/api/auth/signup'], ['POST', '/api/household/join'], ['GET', '/api/invites/ABCDEF']] as const) {
      let last = 0
      for (let i = 0; i < 11; i++) last = (await call(limited.app, token, method, url)).statusCode
      expect(last, url).toBe(429)
    }
    expect((await call(limited.app, token, 'GET', '/api/me')).statusCode).toBe(200)
  })
})

describe('serving the app', () => {
  it('secure cookies, and page addresses fall back to index.html', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'client-'))
    await writeFile(join(dir, 'index.html'), '<p>app</p>')
    await writeFile(join(dir, 'app.js'), 'run()')
    const app = await buildApp({ db: t.db, clientDir: dir, secureCookies: true })
    try {
      for (const url of ['/', '/join/ABC234', '/item/1?x=2']) {
        const page = await app.inject({ url })
        expect([page.statusCode, page.body], url).toEqual([200, '<p>app</p>'])
      }
      expect((await app.inject({ url: '/app.js' })).body).toBe('run()')
      for (const [method, url] of [['GET', '/api/nothing'], ['GET', '/api'], ['GET', '/assets/index-old.js?x=1'],
        ['POST', '/join/ABC234']] as const) {
        const res = await app.inject({ method, url })
        expect([res.statusCode, res.json().error.code], url).toEqual([404, 'not_found'])
      }
      const signup = await call(app, null, 'POST', '/api/auth/signup', { ...account, email: 'secure@example.com' })
      expect(signup.cookies[0]).toMatchObject({ name: 'session', secure: true })
    } finally {
      await app.close()
      await rm(dir, { recursive: true, force: true })
    }
  })
})

it('a new session clears out expired ones', async () => {
  const t = await startApp()
  const old = await signUp(t.app)
  await t.db.query("UPDATE sessions SET expires_at = now() - interval '1 second'")
  const fresh = await signUp(t.app)
  const left = await t.db.query<{ user_id: string }>('SELECT user_id FROM sessions')
  expect(left).toEqual([{ user_id: fresh.user.id }])
  expect(old.user.id).not.toBe(fresh.user.id)
  await t.close()
})
