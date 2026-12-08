import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'electron-vite';

const alias = {
  '@shared': resolve(__dirname, 'src/shared'),
  '@preview': resolve(__dirname, 'packages/swift-preview/src'),
};

export default defineConfig({
  main: { resolve: { alias }, build: { rollupOptions: { input: resolve(__dirname, 'src/main/index.ts') } } },
  preload: {
    resolve: { alias },
    build: { rollupOptions: { input: resolve(__dirname, 'src/preload/index.ts'), output: { format: 'cjs', entryFileNames: 'index.cjs' } } },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias },
    plugins: [react(), tailwindcss()],
    worker: { format: 'es' },
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          preview: resolve(__dirname, 'src/renderer/preview.html'),
        },
      },
    },
  },
});
