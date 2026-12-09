# Releasing Anfinia

How to build the zip you upload to the Chrome Web Store (or give to testers).

## Short version

```powershell
pnpm install --frozen-lockfile
```

```powershell
pnpm data:selectors
```

```powershell
pnpm release
```

This writes `release/anfinia-<version>.zip`. Bump the version first (step 2 below).

## Step by step

### 1. Start from a clean checkout

`git status` should be clean, on the commit you mean to release. Then:

```powershell
pnpm install --frozen-lockfile
```

`--frozen-lockfile` fails if `pnpm-lock.yaml` and the package files disagree, so you build
exactly what was tested.

### 2. Set the version

Chrome requires a higher version than the one already published. Change `version` in
[apps/extension/public/manifest.json](apps/extension/public/manifest.json) (the one Chrome
reads), and to match, in the root `package.json` and `apps/extension/package.json`.

### 3. Build the function database

The function database is generated, not committed (about 11 MB). Without it the wallet still
works but recognises far fewer functions, so **don't ship without it**.

```powershell
pnpm data:selectors
```

The first run takes about 10 minutes and downloads about 2.6 GB from Sourcify. Later runs take
about a minute. It writes `apps/extension/public/data/selectors.bin.gz` and
`selectors.meta.json`. Options and details are in [data/README.md](data/README.md).

The chain and token lists are committed. To refresh them, run `pnpm data:chains` and
`pnpm data:tokens`.

### 4. Optional: check against the real chains

Checks every built-in RPC, default token and known contract on the live networks:

```powershell
$env:LIVE='1'; pnpm test networks.live contracts.live
```

### 5. Build and package

```powershell
pnpm release
```

[scripts/release.mjs](scripts/release.mjs) does this, in order:

1. Checks the function database exists, and stops if not (`--allow-missing-data` builds
   without it).
2. Reads the version from `manifest.json`. Warns if the `package.json` versions differ, or if
   the EIP-6963 id (`WALLET_RDNS`) is still the placeholder.
3. Runs typecheck, lint and tests, stopping at the first failure (`--skip-checks` skips them).
4. Makes the production build: minified, no source maps, no inline scripts (the extension's
   content security policy forbids them).
5. Checks the build: every required file and icon is there, no source maps, no inline scripts,
   and the version matches.
6. Writes the zip with `manifest.json` at the top. It needs no zip tool and is reproducible:
   the same files always give the same zip and SHA-256, which it prints.

The zip holds exactly `apps/extension/dist/`:

```
dist/
├── manifest.json   extension manifest
├── background.js   service worker
├── inpage.js       provider injected into web pages
├── content.js      bridge between pages and the background
├── popup.html      toolbar popup
├── approval.html   dapp approval window
├── assets/         bundled JS and CSS
├── icons/          16, 32, 48, 128 px icons
└── data/           selectors.bin.gz, selectors.meta.json
```

To build without packaging, run `pnpm build`.

### 6. Test the production build

Load `apps/extension/dist` in Chrome (see the README) and, on a testnet:

- create a wallet, lock and unlock it;
- get test funds and send some;
- connect to a dapp such as Remix, switch networks, sign a message and a transaction;
- check Settings shows "Offline database: … known functions", not "not installed".

### Before the first publish

- Replace the placeholder dapp id `WALLET_RDNS` in `apps/extension/src/inpage/provider.ts`
  with a reversed domain you own.
- Re-check Sourcify's data terms (see [data/LICENSES.md](data/LICENSES.md)).
- Read "Known limits and open items" in [Dev.md](Dev.md).
