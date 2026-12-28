/** What makes the try-out build: a few modules swapped, and files for static hosting. */
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url))

const SWAPS = new Map(Object.entries({
  'src/api.ts': 'src/tryout/api.ts',
  'src/router.ts': 'src/tryout/router.ts',
  'src/components/HouseholdActions.tsx': 'src/tryout/HouseholdActions.tsx',
}).map(([from, to]) => [file(from), file(to)]))

export function tryout(): Plugin {
  let outDir = ''
  return {
    name: 'tryout',
    enforce: 'pre',
    configResolved(config) {
      outDir = file(`${config.build.outDir}/`)
    },
    async resolveId(source, importer, options) {
      const found = await this.resolve(source, importer, { ...options, skipSelf: true })
      return found && SWAPS.get(found.id)
    },
    async closeBundle() {
      // The copied manifest names everything from the root of the host.
      const path = `${outDir}manifest.webmanifest`
      const manifest = JSON.parse(await readFile(path, 'utf8'))
      manifest.start_url = './'
      for (const icon of manifest.icons) icon.src = icon.src.replace(/^\//, '')
      await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`)
      // GitHub Pages must serve the files as they are.
      await writeFile(`${outDir}.nojekyll`, '')
    },
  }
}
