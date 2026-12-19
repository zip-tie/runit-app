import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@generated': at('./generated'),
      '@engine': at('./src/engine'),
      '@backend': at('./src/backend'),
      '@ui': at('./src/ui'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['src/test/setup.ts'],
    testTimeout: 2000,
    hookTimeout: 2000,
    restoreMocks: true,
    clearMocks: true,
    unstubGlobals: true,
  },
})
