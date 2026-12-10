import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/__openorigin_android__/' : '/',
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    proxy: {
      '/forum': {
        target: 'https://openorigin.link', changeOrigin: true,
        rewrite: path => path.replace(/^\/forum/, ''),
        cookieDomainRewrite: '127.0.0.1',
      },
    },
  },
  build: { target: 'es2020', sourcemap: false },
  test: { environment: 'jsdom', include: ['src/**/*.test.ts'] },
}));
