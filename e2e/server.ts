/** The built client on a fresh in-memory database, so tests never touch `.data/`. */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildApp } from '../server/app.js'
import { openDb } from '../server/db.js'

const clientDir = resolve('dist/client')

const app = await buildApp({
  db: await openDb(),
  clientDir: existsSync(resolve(clientDir, 'index.html')) ? clientDir : undefined,
  rateLimit: false,
})

await app.listen({ port: 3100, host: '127.0.0.1' })
