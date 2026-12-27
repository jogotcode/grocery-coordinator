import { PGlite, type Transaction } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import pg from 'pg'

export interface Db {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>
  close(): Promise<void>
}

/** A `url` uses a Postgres server; without one, PGlite in `dataDir`, or in memory. */
export async function openDb(url?: string, dataDir?: string): Promise<Db> {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
  return url ? openPostgres(url, schema) : openPglite(schema, dataDir)
}

async function openPostgres(url: string, schema: string): Promise<Db> {
  const pool = new pg.Pool({
    connectionString: url,
    // A database that cannot be reached fails the request instead of holding it forever.
    connectionTimeoutMillis: 10_000,
  })
  // Without a listener, a dropped idle connection would crash the process.
  pool.on('error', (err) => console.error('Postgres connection error:', err.message))

  const bound = (client: pg.PoolClient): Db => {
    const db: Db = {
      query: async <T>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as T[],
      tx: (fn) => fn(db),
      close: async () => {},
    }
    return db
  }

  const db: Db = {
    query: async <T>(sql: string, params?: unknown[]) => (await pool.query(sql, params)).rows as T[],
    async tx(fn) {
      const client = await pool.connect()
      let broken = false
      // The pool stops listening while a client is checked out; unheard, a lost
      // connection would crash the process.
      const onError = (err: Error) => {
        broken = true
        console.error('Postgres connection error:', err.message)
      }
      client.on('error', onError)
      try {
        await client.query('BEGIN')
        const result = await fn(bound(client))
        await client.query('COMMIT')
        return result
      } catch (err) {
        await client.query('ROLLBACK').catch(() => { broken = true })
        throw err
      } finally {
        client.removeListener('error', onError)
        client.release(broken)
      }
    },
    close: () => pool.end(),
  }

  try {
    await db.tx(async (tx) => {
      // Two servers starting at once must not create the same table together.
      await tx.query('SELECT pg_advisory_xact_lock(727274)')
      await tx.query(schema)
    })
  } catch (err) {
    await pool.end()
    throw err
  }
  return db
}

async function openPglite(schema: string, dataDir?: string): Promise<Db> {
  const lite = new PGlite(dataDir)
  await lite.exec(schema)

  const bound = (t: Transaction): Db => {
    const db: Db = {
      query: async <T>(sql: string, params?: unknown[]) => (await t.query<T>(sql, params)).rows,
      tx: (fn) => fn(db),
      close: async () => {},
    }
    return db
  }

  return {
    query: async <T>(sql: string, params?: unknown[]) => (await lite.query<T>(sql, params)).rows,
    tx: (fn) => lite.transaction((t) => fn(bound(t))),
    close: () => lite.close(),
  }
}
