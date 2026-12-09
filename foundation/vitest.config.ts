import path from 'node:path';
import { defineConfig } from 'vitest/config';

const foundationDir = path.resolve(import.meta.dirname);

export default defineConfig({
  resolve: {
    // Keep in sync with vite.config.ts, tsconfig.base.json and docs/BUILD_AND_TEST.md.
    alias: {
      '@': path.join(foundationDir, '..', 'src'),
      '@domain': path.join(foundationDir, '..', 'src', 'domain'),
      '@application': path.join(foundationDir, '..', 'src', 'application'),
      '@data': path.join(foundationDir, '..', 'src', 'data'),
      '@presentation': path.join(foundationDir, '..', 'src', 'presentation'),
      '@infrastructure': path.join(foundationDir, '..', 'src', 'infrastructure'),
      '@bootstrap': path.join(foundationDir, '..', 'src', 'bootstrap'),
    },
  },
  test: {
    // The R01 suites live in foundation/tests (architecture, presentation) and
    // in the repository's tests/ tree (application, data, domain). The legacy
    // .cjs suites under tests/legacy are run by `npm run test:legacy` with
    // node:test, not here.
    include: ['tests/**/*.test.ts', '../tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
