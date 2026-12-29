import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    strictPort: true,
    // Same-origin API in development. A page on localhost calling 127.0.0.1 is cross-site, and
    // browsers would refuse the SameSite session cookies.
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
});
