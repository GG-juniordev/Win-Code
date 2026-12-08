import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, 'src/shared'),
      '@preview': resolve(import.meta.dirname, 'packages/swift-preview/src'),
    },
  },
  test: { include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/visual/**/*.test.ts'], testTimeout: 120_000, hookTimeout: 120_000 },
});
