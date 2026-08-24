import { defineConfig } from 'vitest/config'

/**
 * Separate config so the benchmark never runs in `npm test` or CI: it seeds
 * thousands of rows and takes minutes. Run it deliberately with `npm run bench`.
 *
 * It lives under vitest rather than plain `node` because the app's TypeScript
 * modules use extensionless relative imports, which Node's type stripping
 * cannot resolve. Vitest already resolves them, so this costs no new dependency.
 */
export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    include: ['scripts/*.bench.ts'],
    testTimeout: 900_000,
    hookTimeout: 900_000,
  },
})
