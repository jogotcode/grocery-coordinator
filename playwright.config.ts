import { defineConfig } from '@playwright/test'

const port = 3100

/** Runs against the built app: `npm run build` first. */
export default defineConfig({
  testDir: 'e2e',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: 'chrome',
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    // node itself, not npm: the stop signal has to reach the server.
    command: 'node --import tsx e2e/server.ts',
    port,
    reuseExistingServer: false,
  },
})
