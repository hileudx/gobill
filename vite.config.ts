import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Build frontend langsung ke folder yang di-embed oleh binary Go.
// .gitkeep dipulihkan setelah Vite mengosongkan outDir agar `go test` tetap
// bisa dikompilasi pada checkout baru tanpa hasil build frontend.
const keepEmbedPlaceholder = {
  name: 'keep-webdist-placeholder',
  closeBundle() {
    const dir = path.resolve(__dirname, 'server/webdist');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.gitkeep'), '');
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), keepEmbedPlaceholder],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
    dedupe: ['react', 'react-dom'],
  },
  build: {
    outDir: 'server/webdist',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/assets': 'http://localhost:3000',
    },
  },
});
