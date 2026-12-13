import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const mockDir = (name: string): string =>
  fileURLToPath(new URL(`./test/mocks/${name}.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      uuid: mockDir('uuid'),
      morgan: mockDir('morgan'),
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.d.ts'],
    },
  },
});
