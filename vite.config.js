import { defineConfig } from 'vite';

// The app lives in web/ and imports the engine from src/. Relative base so the built site
// works at any path (e.g. https://<user>.github.io/flexagon-lab/).
export default defineConfig({
  root: 'web',
  base: './',
  build: { outDir: '../dist', emptyOutDir: true },
  server: { fs: { allow: ['..'] } },
});
