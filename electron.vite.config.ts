import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'electron-vite';

const alias = {
  '@shared': resolve(import.meta.dirname, 'src/shared'),
  '@preview': resolve(import.meta.dirname, 'packages/swift-preview/src'),
};

export default defineConfig({
  main: { resolve: { alias }, build: { rollupOptions: { input: resolve(import.meta.dirname, 'src/main/index.ts') } } },
  preload: {
    resolve: { alias },
    build: {
      rollupOptions: {
        input: { index: resolve(import.meta.dirname, 'src/preload/index.ts'), viewport: resolve(import.meta.dirname, 'src/preload/viewport/index.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve(import.meta.dirname, 'src/renderer'),
    resolve: { alias },
    plugins: [react(), tailwindcss()],
    worker: { format: 'es' },
    build: {
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/renderer/index.html'),
          preview: resolve(import.meta.dirname, 'src/renderer/preview.html'),
        },
      },
    },
  },
});
