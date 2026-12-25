import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['{shared,server,client}/test/**/*.test.ts'],
    testTimeout: 15_000,
  },
});
