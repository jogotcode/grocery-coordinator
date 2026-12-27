import { createServer, type Socket } from 'node:net'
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
