import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['server/**/*.test.ts', 'shared/**/*.test.ts', 'client/src/**/*.test.ts'],
    // Each file starts its own in-memory Postgres, which takes a few seconds.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
})
