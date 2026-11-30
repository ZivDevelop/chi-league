import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  // Relative asset paths, so the build runs from any sub-path (GitHub Pages serves it at /chi-league/).
  base: "./",
  // PORT lets a second dev server (a parallel session, a preview) come up
  // alongside one already holding 5173 instead of refusing to start.
  server: { port: Number(process.env.PORT) || 5173, strictPort: false },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
