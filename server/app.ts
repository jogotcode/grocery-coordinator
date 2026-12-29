import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify'
import { resolve } from 'node:path'
import { authRoutes, bearerToken } from './auth.js'
import type { Db } from './db.js'
import { AppError, errorHandler, notFound, sendError } from './errors.js'
import { householdRoutes } from './households.js'
import { itemRoutes } from './items.js'
import { recipeRoutes } from './recipes.js'
import { sectionRoutes } from './sections.js'
import { shopRoutes } from './shops.js'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** A browser sends cookies by itself, so a write from another site must be refused. */
async function checkOrigin(req: FastifyRequest) {
  const { origin } = req.headers
  if (SAFE_METHODS.has(req.method) || bearerToken(req) || origin === undefined) return
  if (URL.parse(origin)?.host !== req.host) {
    throw new AppError(403, 'bad_origin', 'That request came from another site.')
  }
}

export async function buildApp(opts: {
  db: Db
  clientDir?: string
  secureCookies?: boolean
  rateLimit?: boolean
  /** Set behind one hosting proxy, so limits apply to the visitor's address. */
  trustProxy?: boolean
}): Promise<FastifyInstance> {
  const { db, clientDir, secureCookies = false, trustProxy = false } = opts
  // Trust only the proxy that connects to us; a visitor can forge anything before it.
  // (Fastify refuses to trust a plain hop count.)
  const app = Fastify({
    trustProxy: trustProxy && ((_address: string, hop: number) => hop === 0),
    // Errors raised before routing, such as a malformed URL, use the same shape as the rest.
    frameworkErrors: (err, req, reply) => { errorHandler(err, req, reply) },
  })

  app.setErrorHandler(errorHandler)
  // Only JSON (and, on one route, images): a text/plain form post from another site is refused.
  app.removeContentTypeParser('text/plain')
  app.decorateRequest('userId', '')
  app.decorateRequest('householdId', '')
  app.addHook('onRequest', checkOrigin)

  await app.register(cookie)
  const limit = opts.rateLimit ?? true
  if (limit) {
    await app.register(rateLimit, {
      global: false,
      errorResponseBuilder: () => new AppError(429, 'slow_down', 'Too many tries. Wait a minute and try again.'),
    })
  }
  const limited = limit ? { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } } : {}

  await app.register(authRoutes, { db, secureCookies, limited })
  await app.register(householdRoutes, { db, limited })
  await app.register(sectionRoutes, { db })
  await app.register(itemRoutes, { db })
  await app.register(shopRoutes, { db })
  await app.register(recipeRoutes, { db })

  if (clientDir) await app.register(fastifyStatic, { root: resolve(clientDir) })

  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0]!
    // A page in place of a script from an older build would fail in a way nobody can read.
    const isPage = req.method === 'GET' && path !== '/api' && !/^\/(api|assets)\//.test(path)
    if (clientDir && isPage) return reply.sendFile('index.html')
    return sendError(reply, notFound())
  })

  return app
}
