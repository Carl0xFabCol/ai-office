import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// El mismo puerto que usa el servicio (AI_OFFICE_PORT, 4100 por defecto).
const service = `http://127.0.0.1:${process.env.AI_OFFICE_PORT ?? 4100}`;

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': { target: service, ws: true },
      '/health': service,
    },
  },
});
