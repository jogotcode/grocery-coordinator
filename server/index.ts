import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildApp } from './app.js'
import { openDb } from './db.js'

const env = process.env
const production = env.NODE_ENV === 'production'

if (production && !env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. In production the server needs a Postgres database.')
  process.exit(1)
}

const db = await openDb(env.DATABASE_URL, env.DATABASE_URL ? undefined : '.data')
const clientDir = resolve('dist/client')

const app = await buildApp({
  db,
  clientDir: existsSync(resolve(clientDir, 'index.html')) ? clientDir : undefined,
  secureCookies: production,
  rateLimit: production || env.DISABLE_RATE_LIMIT !== '1',
  trustProxy: env.TRUST_PROXY === '1',
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close()
    await db.close()
    process.exit(0)
  })
}

const address = await app.listen({
  port: Number(env.PORT || 3000),
  host: production ? '0.0.0.0' : '127.0.0.1',
})
console.log(`Listening on ${address}`)
