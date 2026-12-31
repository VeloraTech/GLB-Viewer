import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const at = path => fileURLToPath(new URL(path, import.meta.url));

const validatorNotices = {
  name: 'validator-notices',
  generateBundle() {
    for (const file of ['LICENSE', 'NOTICES']) {
      this.emitFile({
        type: 'asset',
        fileName: `gltf_validator.${file}.txt`,
        source: readFileSync(at(`../node_modules/gltf-validator/${file}`)),
      });
    }
  },
};

export default defineConfig({
  root: at('./'),
  base: './',
  publicDir: at('./public'),
  plugins: [react(), tailwindcss(), validatorNotices],
  resolve: {
    alias: [
      { find: /^three$/, replacement: at('../three/build/three.module.js') },
      { find: /^three\/addons\/(.*)$/, replacement: at('../three/examples/jsm') + '/$1' },
      { find: '@', replacement: at('./src') },
    ],
  },
  build: {
    outDir: at('./dist'),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: at('./index.html'),
      external: id => id.endsWith('/gltf-validator/module.mjs'),
      output: {
        entryFileNames: 'viewer.js',
        chunkFileNames: '[name]-[hash].js',
        assetFileNames: '[name][extname]',
      },
    },
  },
  worker: { format: 'es', rollupOptions: { output: { entryFileNames: '[name]-[hash].js' } } },
});
