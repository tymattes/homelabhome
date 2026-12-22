import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `PORT=7272 npm run dev` moves the dev server off a HomeLabHome already on 7171.
const server = `http://localhost:${process.env.PORT ?? 7171}`;

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist/client', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: {
      '/api': server,
      '/logos': server,
    },
  },
});
