import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { ocr } from './ocr.vite.js'
import { tryout } from './tryout.vite.js'

export default defineConfig(({ mode }) => {
  const isTryout = mode === 'tryout'
  return {
    root: fileURLToPath(new URL('.', import.meta.url)),
    // Relative, so the try-out works from whatever path it is put under.
    base: isTryout ? './' : '/',
    plugins: [react(), ocr(), isTryout && tryout()],
    build: { outDir: isTryout ? '../dist/tryout' : '../dist/client', emptyOutDir: true },
    server: {
      // The Host header is kept: the server refuses cookie writes whose Origin does not match it.
      proxy: { '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false } },
    },
  }
})
