import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { openDb } from '../db.js'

test('a database that never answers fails plainly instead of hanging', async () => {
  const sockets: Socket[] = []
  const silent = createServer((socket) => sockets.push(socket))
  await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done))
  const { port } = silent.address() as { port: number }
  try {
    await expect(openDb(`postgres://nobody@127.0.0.1:${port}/none`)).rejects.toThrow(/timeout/i)
  } finally {
    for (const socket of sockets) socket.destroy()
    silent.close()
  }
})

test('receipt names kept before a match could be taken off stay, and one can be now', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'names-'))
  const [home, item] = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002']
  try {
    let db = await openDb(undefined, dir)
    await db.query("INSERT INTO households (id, name, code, founder_id) VALUES ($1, 'Our home', 'ABC123', $1)", [home])
    await db.query("INSERT INTO items (id, household_id, name, quantity) VALUES ($1, $2, 'Milk', 1)", [item, home])
    await db.query('ALTER TABLE receipt_names ALTER COLUMN item_id SET NOT NULL')
    await db.query("INSERT INTO receipt_names (household_id, text, item_id) VALUES ($1, 'MLK', $2)", [home, item])
    await db.close()
    // Twice: every start runs the schema again.
    for (const text of ['CRAN JCE', 'BRD']) {
      db = await openDb(undefined, dir)
      await db.query('INSERT INTO receipt_names (household_id, text, item_id) VALUES ($1, $2, NULL)', [home, text])
      await db.close()
    }
    db = await openDb(undefined, dir)
    expect(await db.query('SELECT text, item_id FROM receipt_names ORDER BY text')).toEqual([
      { text: 'BRD', item_id: null }, { text: 'CRAN JCE', item_id: null }, { text: 'MLK', item_id: item },
    ])
    await db.close()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
