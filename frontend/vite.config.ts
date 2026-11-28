import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Hỗ trợ đặt ở gốc subdomain (/) hoặc thư mục con (/ttb/) qua VITE_BASE_PATH
const base = process.env.VITE_BASE_PATH || '/';

export default defineConfig({
  base,
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8765',
      '/health': 'http://127.0.0.1:8765',
    },
  },
  build: {
    sourcemap: false,
  },
});
