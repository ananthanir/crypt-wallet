// Build the extension for release and package it as a Chrome Web Store zip.
//
//   pnpm release [--skip-checks] [--allow-missing-data]
//
// Steps: verify the offline data exists → typecheck, lint, test → production build →
// verify the build output → write release/ananth-wallet-<version>.zip.
// The version comes from apps/extension/public/manifest.json (the one Chrome reads).
//
// The zip is written by this script (no zip tool needed), so it works the same on Windows,
// macOS and Linux, uses forward slashes, has manifest.json at the top level, and is
// reproducible: the same files always give the same bytes.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..');
const EXT = resolve(ROOT, 'apps', 'extension');
const DIST = resolve(EXT, 'dist');
const OUT_DIR = resolve(ROOT, 'release');
const args = new Set(process.argv.slice(2));

const step = (msg) => console.log(`\n▶ ${msg}`);
const warn = (msg) => console.warn(`⚠  ${msg}`);
function fail(msg) {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}

function run(cmd, cmdArgs) {
  // pnpm is a .cmd shim on Windows, which needs a shell. The arguments are fixed strings
  // from this file, so joining them into one command line is safe.
  const r =
    process.platform === 'win32'
      ? spawnSync(`${cmd} ${cmdArgs.join(' ')}`, { cwd: ROOT, stdio: 'inherit', shell: true })
      : spawnSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) fail(`"${cmd} ${cmdArgs.join(' ')}" failed`);
}

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

// --- 1. Preconditions -------------------------------------------------------------------------

step('Checking the offline data');
const dataFile = resolve(EXT, 'public', 'data', 'selectors.bin.gz');
if (!existsSync(dataFile)) {
  const msg =
    'apps/extension/public/data/selectors.bin.gz is missing. Run `pnpm data:selectors` first ' +
    '(about 10 minutes the first time).';
  if (args.has('--allow-missing-data'))
    warn(`${msg} Continuing: the wallet will decode far fewer functions.`);
  else fail(`${msg} Or pass --allow-missing-data to build without it.`);
} else {
  const meta = await readJson(resolve(EXT, 'public', 'data', 'selectors.meta.json')).catch(
    () => null,
  );
  console.log(
    meta
      ? `selector database: ${meta.selectors.toLocaleString('en-US')} selectors, built ${meta.generatedAt.slice(0, 10)}`
      : 'selector database present',
  );
}

const manifest = await readJson(resolve(EXT, 'public', 'manifest.json'));
const version = manifest.version;
console.log(`version (manifest.json): ${version}`);
for (const p of ['package.json', 'apps/extension/package.json']) {
  const v = (await readJson(resolve(ROOT, p))).version;
  if (v !== version) warn(`${p} says version ${v}, but manifest.json says ${version}`);
}

const inpageSrc = await readFile(resolve(EXT, 'src', 'inpage', 'provider.ts'), 'utf8');
if (inpageSrc.includes("'io.github.ananth-wallet'")) {
  warn('WALLET_RDNS is still the placeholder "io.github.ananth-wallet" (src/inpage/provider.ts).');
}

// --- 2. Checks and build ----------------------------------------------------------------------

if (args.has('--skip-checks')) {
  warn('Skipping typecheck, lint and tests (--skip-checks)');
} else {
  step('Typecheck');
  run('pnpm', ['typecheck']);
  step('Lint');
  run('pnpm', ['lint']);
  step('Tests');
  run('pnpm', ['test']);
}

step('Production build');
run('pnpm', ['--filter', '@ananth-wallet/extension', 'build']);

// --- 3. Verify the build output ---------------------------------------------------------------

step('Verifying the build');
async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full)));
    else out.push(full);
  }
  return out;
}

const files = (await listFiles(DIST))
  .map((full) => ({ full, name: relative(DIST, full).split(sep).join('/') }))
  .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
const names = new Set(files.map((f) => f.name));

const required = [
  'manifest.json',
  'background.js',
  'inpage.js',
  'content.js',
  'popup.html',
  'approval.html',
];
for (const icon of Object.values(manifest.icons ?? {})) required.push(icon);
for (const r of required) if (!names.has(r)) fail(`Build output is missing ${r}`);
if (!args.has('--allow-missing-data') && !names.has('data/selectors.bin.gz')) {
  fail('Build output is missing data/selectors.bin.gz');
}
const maps = files.filter((f) => f.name.endsWith('.map'));
if (maps.length > 0) fail(`Source maps in a release build: ${maps.map((f) => f.name).join(', ')}`);
const builtManifest = await readJson(resolve(DIST, 'manifest.json'));
if (builtManifest.version !== version)
  fail('dist/manifest.json has a different version than the source');
for (const html of files.filter((f) => f.name.endsWith('.html'))) {
  const text = await readFile(html.full, 'utf8');
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(text))
    fail(`${html.name} has an inline script (blocked by the CSP)`);
}
console.log(`${files.length} files, all required files present, no source maps, no inline scripts`);

// --- 4. Zip -----------------------------------------------------------------------------------

step('Packaging');

// Fixed timestamp (1980-01-01 00:00) so the same input always gives the same zip.
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

function buildZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, body);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4); // version made by
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(DOS_TIME, 12);
    cd.writeUInt16LE(DOS_DATE, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(body.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBuf, end]);
}

const entries = await Promise.all(
  files.map(async (f) => ({ name: f.name, data: await readFile(f.full) })),
);
const zip = buildZip(entries);
await mkdir(OUT_DIR, { recursive: true });
const zipPath = resolve(OUT_DIR, `ananth-wallet-${version}.zip`);
await writeFile(zipPath, zip);

const size = (await stat(zipPath)).size;
const sha256 = createHash('sha256').update(zip).digest('hex');
console.log(`\n✔ ${relative(ROOT, zipPath)}`);
console.log(`  ${entries.length} files, ${(size / 1e6).toFixed(1)} MB`);
console.log(`  sha256 ${sha256}`);
console.log('\nNext: upload the zip at https://chrome.google.com/webstore/devconsole');
console.log('Before the first publish, see "Known limits and open items" in Dev.md.');
