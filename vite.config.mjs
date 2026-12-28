// Builds the viewer UI into app/, which the launcher serves. Three.js stays the
// vendored copy in three/, so there is one version for the app and the tests.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const at = path => fileURLToPath(new URL(path, import.meta.url));

// Apache-2.0 requires the validator's license and notices to travel with it.
const validatorNotices = {
  name: 'validator-notices',
  generateBundle() {
    for (const file of ['LICENSE', 'NOTICES']) {
      this.emitFile({ type: 'asset', fileName: `gltf_validator.${file}.txt`, source: readFileSync(at(`./node_modules/gltf-validator/${file}`)) });
    }
  },
};

export default defineConfig({
  root: at('./ui'),
  base: '/app/',
  publicDir: false,
  plugins: [react(), tailwindcss(), validatorNotices],
  resolve: {
    alias: [
      { find: /^three$/, replacement: at('./three/build/three.module.js') },
      { find: /^three\/addons\/(.*)$/, replacement: at('./three/examples/jsm') + '/$1' },
      { find: '@', replacement: at('./ui/src') },
    ],
  },
  build: {
    outDir: at('./app'),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: at('./ui/viewer.html'),
      // The validator's Node entry point is only used by the tests.
      external: id => id.endsWith('/gltf-validator/module.mjs'),
      // Lazy chunks are content-hashed so an open tab never mixes two builds.
      output: {
        entryFileNames: 'viewer.js',
        chunkFileNames: '[name]-[hash].js',
        assetFileNames: '[name][extname]',
      },
    },
  },
  worker: { format: 'es', rollupOptions: { output: { entryFileNames: '[name]-[hash].js' } } },
});
