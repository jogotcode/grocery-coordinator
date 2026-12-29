import { defineConfig } from '@playwright/test'

const port = 3101

/** Runs against the try-out build on a plain static server: `npm run build:tryout` first. */
export default defineConfig({
  testDir: 'e2e-tryout',
  outputDir: 'test-results/tryout',
  use: {
    baseURL: `http://127.0.0.1:${port}/grocery-coordinator-tryout/`,
    channel: 'chrome',
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: 'node --import tsx e2e-tryout/server.ts',
    port,
    reuseExistingServer: false,
  },
})
