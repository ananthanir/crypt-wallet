# ananth-wallet

A calm, MetaMask-style wallet for Chrome (Manifest V3) that explains every transaction in plain language.

Two things set it apart from other wallets:

- **Almost no animation.** The only motion is a 120 ms colour fade, and you can turn it off in Settings (it also follows your OS "reduce motion" setting).
- **No raw hex.** Calldata is decoded offline and shown as a sentence, such as "Allow Uniswap V2 Router to spend unlimited USDC", with warnings for risky requests.

> Status: early (v0.1.0). Use test wallets and testnets until it has been reviewed and tested in real Chrome with real dapps.

## Features

- Expanded view: open the wallet in a full browser tab (the ⤢ button in the popup's header), like MetaMask's "expand view". The popup closes whenever it loses focus; the tab doesn't. Setup always happens in a tab: the wallet opens one on first install, and until a wallet exists, clicking the toolbar icon opens (or focuses) that tab instead of the popup.
- A calm card-style design with rounded corners, the same in the toolbar popup and the expanded tab.
- Light, dark or match-system theme, switched with sun / moon / half-circle symbols in the welcome page's top-right corner and in Settings.
- Create a wallet (12 or 24 word BIP-39 phrase) or import one; several accounts that match MetaMask's addresses.
- Password-encrypted vault (scrypt + AES-256-GCM) that auto-locks.
- Send and receive the native currency and ERC-20 tokens; token balances and activity.
- Built-in networks: Ethereum, Base, Arbitrum One, OP Mainnet, Polygon, Sepolia and Base Sepolia, using free public RPCs. You can use your own RPC for any network or add custom networks.
- Dapp connection through EIP-1193 (`window.ethereum`) and EIP-6963 (multi-wallet discovery), per-site permissions.
- Transaction, message (`personal_sign`, Sign-In with Ethereum) and EIP-712 typed-data signing, each decoded and explained before you confirm.
- Risk warnings: unlimited approvals, approvals to personal accounts, copycat tokens, phishing sign-ins, hidden characters in text, signatures for the wrong chain, and more.
- Offline-first decoding: a bundled database of about 724,000 function selectors. An optional online lookup (off by default) sends only the 4-byte selector.

## Repository layout

```
apps/extension/    Chrome extension (Vite + React + Tailwind)
packages/vault/    BIP-39 / BIP-44 keys, scrypt + AES-256-GCM encrypted vault, in-memory keyring
packages/networks/ built-in networks, RPCs, default tokens, chain and token snapshots
packages/decoder/  offline calldata / typed-data / message decoding and risk warnings
scripts/data/      builds the offline datasets
data/              dataset docs and licenses (data/raw/ holds git-ignored download caches)
```

More detail: [Dev.md](Dev.md) explains the whole app, every component and library, and how the data was built. [plan.md](plan.md) holds the original plan.

## Requirements

- Node 20 or later (developed on Node 25)
- [pnpm](https://pnpm.io) 11 (`npm install -g pnpm`)
- Google Chrome 116 or later

## Quick start (development)

```powershell
pnpm install
```

```powershell
pnpm data:selectors
```

```powershell
pnpm build
```

Then load it in Chrome:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose `apps/extension/dist`.
3. After each rebuild, click the reload icon on the extension card, and reload any open dapp tabs.

`pnpm dev` rebuilds on every change (unminified, with inline source maps).

To try it with a dapp, open <https://remix.ethereum.org>, choose **Injected Provider** under "Environment", and pick ananth-wallet. For a local node such as Anvil, add it under Settings → Networks and RPCs (`http://127.0.0.1:8545` is allowed; other `http://` URLs are not).

## Build the extension for deployment

This produces the zip file you upload to the Chrome Web Store (or give to testers).

### The short version

```powershell
pnpm install --frozen-lockfile
```

```powershell
pnpm data:selectors
```

```powershell
pnpm release
```

`pnpm release` ([scripts/release.mjs](scripts/release.mjs)) does the rest and writes `release/ananth-wallet-<version>.zip`, ready to upload. Run `pnpm data:selectors` first (it is slow and only needed once; see below). Before each release, bump the version (step 2 below).

What `pnpm release` does, in order:

1. Checks that the selector database exists, and fails if it does not (pass `--allow-missing-data` to build without it).
2. Reads the version from `apps/extension/public/manifest.json` and warns if the `package.json` versions differ or the EIP-6963 id is still the placeholder.
3. Runs typecheck, lint and the tests, and stops on the first failure (pass `--skip-checks` to skip them).
4. Builds the production extension.
5. Verifies the build: all required files and icons exist, no source maps, no inline scripts, and the version matches.
6. Writes the zip, with `manifest.json` at the top level. It needs no zip tool, works the same on Windows, macOS and Linux, and is reproducible: the same files always give the same zip and the same SHA-256, which it prints.

### Step by step

#### 1. Start from a clean checkout

```powershell
git status
```

It should be clean, on the commit you mean to release.

```powershell
pnpm install --frozen-lockfile
```

`--frozen-lockfile` fails if `pnpm-lock.yaml` and the package files disagree, so you build exactly what was tested.

#### 2. Set the version

Chrome requires a higher version number than the one already published. Edit `version` in [apps/extension/public/manifest.json](apps/extension/public/manifest.json) (this is the one Chrome reads). For consistency, bump `version` in the root `package.json` and `apps/extension/package.json` too.

#### 3. Build the offline selector database

The function-selector database is not committed (it is about 11 MB and generated). Without it the wallet still works, but decodes only its small built-in set of functions and guesses far fewer function names, so **do not ship without it**.

```powershell
pnpm data:selectors
```

The first run takes about 10 minutes and downloads about 2.6 GB (it reads only the columns it needs from Sourcify's export). Later runs take about a minute. Afterwards these files exist:

- `apps/extension/public/data/selectors.bin.gz`
- `apps/extension/public/data/selectors.meta.json`

The chain and token snapshots are committed and need no step. To refresh them first, run `pnpm data:chains` and `pnpm data:tokens`.

#### 4. Optional: check the real chains

Check every built-in RPC, default token and known contract against the live chains before a release:

```powershell
$env:LIVE='1'; pnpm test networks.live contracts.live
```

#### 5. Build and package

```powershell
pnpm release
```

The production build is minified, has no source maps and no inline scripts (the extension's content security policy forbids them). `apps/extension/dist/` contains:

```
dist/
├── manifest.json        extension manifest
├── background.js        service worker
├── inpage.js            provider injected into web pages
├── content.js           bridge between pages and the background
├── popup.html           toolbar popup
├── approval.html        dapp approval window
├── assets/              bundled JS and CSS
├── icons/               16, 32, 48, 128 px icons
└── data/                selectors.bin.gz + selectors.meta.json
```

The zip holds exactly these files. To build without packaging, run `pnpm build`.

#### 6. Test the production build

Load `apps/extension/dist` in Chrome (steps under Quick start) and check, on a testnet:

- create a wallet, lock and unlock it;
- receive test funds and send some;
- connect to a dapp (for example Remix), switch networks, sign a message and a transaction;
- Settings shows "Offline database: … known functions", not "not installed".

#### 7. Check the zip (optional)

`pnpm release` prints the zip's size and SHA-256. To see its contents, use Windows PowerShell or any zip tool (`manifest.json` must be listed with no folder or `./` in front of it):

```powershell
tar -tf release/ananth-wallet-0.1.0.zip
```

#### 8. Publish to the Chrome Web Store

1. Register as a developer at the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole) (one-time registration fee).
2. Click **New item** and upload the zip.
3. Fill in the store listing: description, screenshots (1280×800 or 640×400), the 128 px icon, category, and a link to your privacy policy.
4. Fill in the **Privacy** tab (see the checklist below).
5. Submit for review. Reviews of wallet extensions can take longer than usual. To update later, bump the version, rebuild, and upload a new zip to the same item.

For testers, share the zip: they unzip it, open `chrome://extensions`, enable Developer mode and use **Load unpacked** on the unzipped folder.

### Before you publish: checklist

- [ ] **Replace the EIP-6963 id.** `WALLET_RDNS` in [apps/extension/src/inpage/provider.ts](apps/extension/src/inpage/provider.ts) is the placeholder `io.github.ananth-wallet`. Use a reversed domain you control (for example `xyz.yourdomain` for `yourdomain.xyz`, or `io.github.<your-username>`). Dapps use it to remember which wallet a user picked, so changing it later forgets that choice.
- [ ] **Confirm the Sourcify data terms.** The selector database comes from Sourcify's export, whose license is not stated (the Sourcify code is MIT; the dataset's terms are unconfirmed). Ask Sourcify and record the answer in [data/LICENSES.md](data/LICENSES.md). If they say no, ship without the database and rely on the built-in set plus the optional online lookup. The chain and token snapshots are MIT.
- [ ] **Add a license for the project.** There is no `LICENSE` file yet.
- [ ] **Write a privacy policy.** What to say (it matches what the code does):
  - the wallet has no servers and no analytics, and collects no personal data;
  - the vault is encrypted and stored locally; the password and keys never leave the browser;
  - to read balances, send transactions and look up tokens, it sends your addresses and requests to the RPC for the selected network (public RPCs can see your IP address and addresses; you can use your own RPC);
  - the optional online function lookup (off by default) sends only a 4-byte function selector to `api.4byte.sourcify.dev`.
- [ ] **Permission justifications** for the store review:
  - `storage`: save the encrypted vault, settings, tokens and networks locally;
  - `alarms`: lock the wallet after the inactivity timeout;
  - content scripts on `http://*/*` and `https://*/*`: inject the wallet provider (`window.ethereum`) so dapps can connect. They run only in the top frame and send no page content anywhere.
  - the extension requests no host permissions and no remote code.
- [ ] **Run the wider manual tests** that are not done yet: real Chrome with Remix and with Sepolia, and a final pass of the security review items listed in [Dev.md](Dev.md).
- [ ] **Back up and tag.** Push the release commit and tag it, for example `git tag v0.1.0`, so the zip can be rebuilt from the same source.

## Offline data

The wallet decodes transactions without network lookups. Its datasets are built by scripts that download public sources. How each dataset was obtained is in [data/README.md](data/README.md); sources and licenses are in [data/LICENSES.md](data/LICENSES.md).

| Command               | Output                                                              | Time                            |
| --------------------- | ------------------------------------------------------------------- | ------------------------------- |
| `pnpm data:chains`    | `packages/networks/src/data/chains.json` (committed)                | seconds                         |
| `pnpm data:tokens`    | `packages/networks/src/data/tokens.json` (committed)                | seconds                         |
| `pnpm data:selectors` | `apps/extension/public/data/selectors.bin.gz` (git-ignored, ~11 MB) | ~10 min first run, ~1 min after |

`pnpm data:all` runs all three. `data:selectors` caches usage counts in `data/raw/` (git-ignored), so later runs only redo the fast second phase. Options:

- `--min-count=N`: keep functions used by at least N verified contracts. The default is 10, which gives 724k selectors, 11 MB gzipped and about 25 MB in memory. 5 gives 1.3M selectors and 21 MB; 2 gives 2.7M and 43 MB.
- `--max-per-selector=N`: the default is 3.
- `--refresh`: rebuild the usage cache.
- `--limit=N`: a trial run on the first N files.

## Commands

| Command                           | What it does                                                        |
| --------------------------------- | ------------------------------------------------------------------- |
| `pnpm install`                    | install all workspace dependencies                                  |
| `pnpm build`                      | build the extension into `apps/extension/dist`                      |
| `pnpm dev`                        | rebuild `dist` on every change                                      |
| `pnpm test`                       | unit tests                                                          |
| `pnpm typecheck`                  | TypeScript checks for every package                                 |
| `pnpm lint`                       | ESLint                                                              |
| `pnpm format`                     | Prettier (write)                                                    |
| `pnpm data:all`                   | rebuild chains, tokens and selector database                        |
| `$env:LIVE='1'; pnpm test <name>` | opt-in tests that hit real RPCs (`networks.live`, `contracts.live`) |

## Safety notes

- Use only test wallets and testnets while developing.
- The recovery phrase and private keys exist only in the background service worker. They are never sent to the popup or to web pages, except the recovery phrase on the "reveal" screen after you enter your password.
- "Reset with recovery phrase" on the unlock screen replaces the wallet without the old password, like other wallets' "forgot password" flow. Back up your phrase.
