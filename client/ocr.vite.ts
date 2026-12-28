/** Serves the text reader's files from the app itself: copied into the build, read from npm in dev. */
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import type { Plugin } from 'vite'
import { OCR_DIR, OCR_FILES } from './src/ocrFiles.js'

const { resolve } = createRequire(import.meta.url)
/** By folder, because packages do not let every file be resolved by name. */
function read(path: string) {
  const parts = path.split('/')
  const name = parts.splice(0, path.startsWith('@') ? 2 : 1).join('/')
  return readFile(resolve(`${name}/package.json`).replace(/package\.json$/, parts.join('/')))
}

export function ocr(): Plugin {
  return {
    name: 'ocr',
    // Without this the dev server finds the reader on first use, and reloads the page to prepare it.
    config: () => ({ optimizeDeps: { include: ['tesseract.js'] } }),
    async generateBundle() {
      for (const [name, path] of Object.entries(OCR_FILES)) {
        this.emitFile({ type: 'asset', fileName: OCR_DIR + name, source: await read(path) })
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const prefix = server.config.base + OCR_DIR
        const url = req.url?.split('?')[0] ?? ''
        const name = url.startsWith(prefix) ? url.slice(prefix.length) : ''
        if (!Object.hasOwn(OCR_FILES, name)) return next()
        read(OCR_FILES[name]!).then((body) => {
          res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
          res.end(body)
        }, next)
      })
    },
  }
}
