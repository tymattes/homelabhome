import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `PORT=7272 npm run dev` moves the dev server off a HomeLabHome already on 7171.
// The page's own Host is passed on: the server compares it with Origin (src/server/guard.ts).
const server = { target: `http://localhost:${process.env.PORT || 7171}`, changeOrigin: false };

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
