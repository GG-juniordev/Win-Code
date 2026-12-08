// Builds only the preview runtime, for tests that do not need Electron.
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = resolve(import.meta.dirname, '../..');
export default defineConfig({
  root: resolve(root, 'src/renderer'),
  plugins: [react()],
  resolve: { alias: { '@shared': resolve(root, 'src/shared'), '@preview': resolve(root, 'packages/swift-preview/src') } },
  build: { outDir: resolve(root, 'out/preview-test'), emptyOutDir: true, rollupOptions: { input: resolve(root, 'src/renderer/preview.html') } },
});
