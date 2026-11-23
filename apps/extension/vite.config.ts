import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const root = import.meta.dirname;

/**
 * Extension pages + background service worker (ES modules).
 * Content scripts can't be ES modules; they are built separately by scripts/build.mjs.
 * The background must land at dist/background.js because manifest.json names it.
 * dist/ is cleaned by scripts/build.mjs, not here, so watch rebuilds don't delete the
 * separately built content scripts.
 */
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'chrome116',
    sourcemap: mode === 'development' ? 'inline' : false,
    minify: mode !== 'development',
    // No inline scripts: extension CSP is script-src 'self'.
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        popup: resolve(root, 'popup.html'),
        approval: resolve(root, 'approval.html'),
        background: resolve(root, 'src/background/index.ts'),
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
}));
