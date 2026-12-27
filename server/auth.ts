import type { FastifyInstance, FastifyReply, FastifyRequest, RouteShorthandOptions } from 'fastify'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { Db } from './db.js'
import { AppError, hasNoNul, nameSchema, noHousehold, parse } from './errors.js'
import { getMe } from './households.js'

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the `signedIn` and `inHousehold` hooks. */
    userId: string
    /** Set by the `inHousehold` hook. */
    householdId: string
  }
}

const SESSION_SECONDS = 90 * 24 * 60 * 60
const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>

async function hashPassword(password: string, salt = randomBytes(16)): Promise<string> {
  const key = await derive(password, salt, 64)
  return `${salt.toString('hex')}:${key.toString('hex')}`
}

async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [salt = '', key = ''] = stored.split(':')
  const actual = await derive(password, Buffer.from(salt, 'hex'), 64)
  const expected = Buffer.from(key, 'hex')
  return expected.length === actual.length && timingSafeEqual(actual, expected)
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export function bearerToken(req: FastifyRequest): string | undefined {
  return /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? '')?.[1]
}

const sessionToken = (req: FastifyRequest) => bearerToken(req) ?? req.cookies.session

async function findUser(db: Db, req: FastifyRequest) {
  const token = sessionToken(req)
  const [user] = token
    ? await db.query<{ id: string; household_id: string | null }>(
        `SELECT u.id, u.household_id FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`,
        [hashToken(token)],
      )
    : []
  if (!user) throw new AppError(401, 'signed_out', 'Please sign in.')
  return user
}

/** Route hooks. They run before the body is read, so strangers cannot upload. */
export function guards(db: Db) {
  return {
    async signedIn(req: FastifyRequest) {
      req.userId = (await findUser(db, req)).id
    },
    async inHousehold(req: FastifyRequest) {
      const user = await findUser(db, req)
      if (!user.household_id) throw noHousehold()
      req.userId = user.id
      req.householdId = user.household_id
    },
  }
}

const email = z.string('Enter your email.').trim().toLowerCase()
const passwordMessage = 'Use a password of 8 to 200 characters.'

const signUpBody = z.object({
  name: nameSchema('Your name', 60),
  email: email.pipe(z.email('Enter a valid email address.').max(254, 'Enter a valid email address.')),
  password: z.string(passwordMessage).min(8, passwordMessage).max(200, passwordMessage),
}, 'Enter your name, email and password.')

const signInBody = z.object({
  email: email.refine(hasNoNul, 'Enter your email.'),
  password: z.string('Enter your password.').max(200, passwordMessage),
}, 'Enter your email and password.')

export async function authRoutes(
  app: FastifyInstance,
  opts: { db: Db; secureCookies: boolean; limited: RouteShorthandOptions },
) {
  const { db, secureCookies, limited } = opts
  const { signedIn } = guards(db)
  const cookie = { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookies } as const
  // Checked when the email is unknown, so that answer takes as long as a wrong password.
  const decoy = await hashPassword(randomBytes(16).toString('hex'))

  async function startSession(reply: FastifyReply, userId: string) {
    const token = randomBytes(32).toString('base64url')
    await db.query('DELETE FROM sessions WHERE expires_at <= now()')
    await db.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES ($1, $2, now() + make_interval(secs => $3))`,
      [hashToken(token), userId, SESSION_SECONDS],
    )
    reply.setCookie('session', token, { ...cookie, maxAge: SESSION_SECONDS })
    return { ...(await getMe(db, userId)), token }
  }

  app.post('/api/auth/signup', limited, async (req, reply) => {
    const body = parse(signUpBody, req.body)
    const [user] = await db.query<{ id: string }>(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      [body.name, body.email, await hashPassword(body.password)],
    )
    if (!user) throw new AppError(409, 'email_taken', 'That email already has an account.')
    reply.code(201)
    return startSession(reply, user.id)
  })

  app.post('/api/auth/signin', limited, async (req, reply) => {
    const body = parse(signInBody, req.body)
    const [user] = await db.query<{ id: string; password_hash: string }>(
      'SELECT id, password_hash FROM users WHERE email = $1',
      [body.email],
    )
    const matches = await passwordMatches(body.password, user?.password_hash ?? decoy)
    if (!user || !matches) throw new AppError(401, 'bad_credentials', 'That email or password is not right.')
    return startSession(reply, user.id)
  })

  app.post('/api/auth/signout', async (req, reply) => {
    const token = sessionToken(req)
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
    return reply.clearCookie('session', cookie).code(204).send()
  })

  app.get('/api/me', { onRequest: signedIn }, async (req) => getMe(db, req.userId))
}
