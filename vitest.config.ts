import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    include: ['src/**/*.test.ts'],
  },
  resolve: {
    conditions: ['react-server'],
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
