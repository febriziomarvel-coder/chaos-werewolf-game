import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Dua halaman: permainan (/) dan daftar game (/game/).
  build: { rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), game: fileURLToPath(new URL('game/index.html', import.meta.url)) } } },
  // Host asli diteruskan (tanpa changeOrigin) supaya pemeriksaan origin di server tetap berlaku saat dev.
  server: { proxy: { '/ws': { target: 'http://localhost:3001', ws: true } } },
});
