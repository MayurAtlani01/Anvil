import path from 'path';
import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so tests run without the extension bundler.
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: { include: ['tests/**/*.test.ts', 'src/**/*.test.ts'], environment: 'node' },
});
