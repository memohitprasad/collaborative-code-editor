import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' },
  define: { global: 'globalThis' },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_BACKEND === 'spring' ? 'http://127.0.0.1:8080' : 'http://127.0.0.1:3190',
        changeOrigin: false,
      },
      '/ws': {
        target: process.env.VITE_BACKEND === 'spring' ? 'http://127.0.0.1:8080' : 'http://127.0.0.1:3190',
        changeOrigin: false,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
