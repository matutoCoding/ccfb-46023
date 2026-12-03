import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: false,
    open: false
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2000
  }
});
