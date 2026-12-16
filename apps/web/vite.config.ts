import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:3100',
        rewrite: (path) => path.replace(/^\/api(?=\/|$)/u, ''),
      },
    },
  },
  test: {
    name: 'web',
    environment: 'jsdom',
  },
});
