/** Files only, under a sub-path, as GitHub Pages serves them. There is no app server. */
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'

const root = resolve('dist/tryout')
// Three places, to show that one build works from any of them; the first is where it is published.
const bases = ['/grocery-coordinator/', '/grocery-coordinator-tryout/', '/elsewhere/deeper/']

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.gz': 'application/gzip',
  '.webmanifest': 'application/manifest+json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

createServer(async (req, res) => {
  const path = new URL(req.url!, 'http://localhost').pathname
  const base = bases.find((one) => path.startsWith(one))
  try {
    if (!base) throw new Error('outside the site')
    const file = join(root, normalize(`/${path.slice(base.length) || 'index.html'}`))
    const body = await readFile(file)
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' })
    res.end(body)
  } catch {
    res.writeHead(404).end()
  }
}).listen(3101, '127.0.0.1')
