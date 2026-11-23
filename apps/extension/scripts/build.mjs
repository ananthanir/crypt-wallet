// Builds the extension into dist/:
//   1. extension pages + background (vite.config.ts, ES modules)
//   2. content scripts inpage.js and content.js as self-contained classic scripts (IIFE),
//      because Chrome does not load content scripts as ES modules.
// Usage: node scripts/build.mjs [--watch] [--dev]
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';

const root = resolve(import.meta.dirname, '..');
const watch = process.argv.includes('--watch');
const mode = process.argv.includes('--dev') ? 'development' : 'production';
const dev = mode === 'development';

await rm(resolve(root, 'dist'), { recursive: true, force: true });

if (!existsSync(resolve(root, 'public', 'data', 'selectors.bin.gz'))) {
  console.warn(
    '\n⚠  public/data/selectors.bin.gz is missing: the wallet will only decode its built-in\n' +
      '   signature set. Run `pnpm data:selectors` at the repo root to build the full database.\n',
  );
}

await build({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  mode,
  build: { watch: watch ? {} : null },
});

for (const name of ['inpage', 'content']) {
  await build({
    root,
    configFile: false,
    mode,
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      target: 'chrome116',
      minify: !dev,
      sourcemap: dev ? 'inline' : false,
      watch: watch ? {} : null,
      lib: {
        entry: resolve(root, `src/${name}/index.ts`),
        formats: ['iife'],
        name: `ananthWallet_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
  if (!watch) console.log(`built dist/${name}.js`);
}
