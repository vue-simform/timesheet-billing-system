import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    globalSetup: ['tests/globalSetup.ts'],
    // DB-backed tests share one seeded database; keep runs fast but predictable.
    testTimeout: 15_000,
    hookTimeout: 60_000,
  },
});
