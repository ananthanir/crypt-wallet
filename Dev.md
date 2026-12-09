# Anfinia: developer guide

This guide explains how Anfinia is built, piece by piece: what each part does, why it
was chosen, every library it uses, and how its offline data (especially the function-selector
database) was produced. Read it top to bottom once, then use the headings as a reference.

For the original plan and the decisions behind it, see [plan.md](plan.md). For the data sources
and licenses, see [data/README.md](data/README.md) and [data/LICENSES.md](data/LICENSES.md).

---

## Contents

1. [What the wallet is](#1-what-the-wallet-is)
2. [Tech stack](#2-tech-stack)
3. [Libraries, one by one](#3-libraries-one-by-one)
4. [Repository layout](#4-repository-layout)
5. [Build it step by step](#5-build-it-step-by-step)
6. [Architecture: how the pieces talk](#6-architecture-how-the-pieces-talk)
7. [Package: vault (keys and encryption)](#7-package-vault-keys-and-encryption)
8. [Package: networks](#8-package-networks)
9. [Package: decoder (plain-language transactions)](#9-package-decoder-plain-language-transactions)
10. [The extension: background service worker](#10-the-extension-background-service-worker)
11. [The extension: dapp provider (inpage + content script)](#11-the-extension-dapp-provider-inpage--content-script)
12. [The extension: popup and approval window](#12-the-extension-popup-and-approval-window)
13. [Offline data: how it was obtained](#13-offline-data-how-it-was-obtained)
14. [Security model](#14-security-model)
15. [Testing](#15-testing)
16. [Tooling and conventions](#16-tooling-and-conventions)
17. [Common tasks](#17-common-tasks)
18. [Known limits and open items](#18-known-limits-and-open-items)

---

## 1. What the wallet is

A Chrome extension (Manifest V3) wallet for EVM chains, in the style of MetaMask, with two
deliberate differences:

- **Calm UI.** Almost no animation. The only transitions are 120 ms colour/opacity fades, and
  they can be turned off in Settings (and follow the OS "reduce motion" setting).
- **Plain-language transactions.** Calldata is never shown as raw hex by default. Every
  transaction, message and typed-data signature is decoded offline and described in one
  sentence ("Allow Uniswap V2 Router to spend unlimited USDC"), with risk warnings.

Scope:

- Create a wallet (BIP-39 recovery phrase, 12 or 24 words) or import one.
- A password-encrypted vault; auto-lock.
- Several accounts (BIP-44, same addresses as MetaMask).
- Send and receive the native currency and ERC-20 tokens; token balances.
- Built-in networks with free public RPCs, your own RPC per network, and custom networks.
- Dapp connection through EIP-1193 (`window.ethereum`) and EIP-6963 (multi-wallet discovery).
- Transaction, `personal_sign` and EIP-712 typed-data signing, each decoded and explained.

---

## 2. Tech stack

| Layer               | Choice                               | Why                                                                                                                                                                                    |
| ------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform            | Chrome extension, Manifest V3        | MV3 is the only format Chrome accepts for new extensions. Chrome first; other Chromium browsers work the same way.                                                                     |
| Language            | TypeScript 6 (strict)                | A wallet handles money; types catch whole classes of bugs (wrong units, missing fields). TypeScript is pinned to `~6.0` because `typescript-eslint` does not support TypeScript 7 yet. |
| UI                  | React 19                             | Well known, small enough for a popup, and the hooks model fits "load data from the background, show it".                                                                               |
| Styling             | Tailwind CSS 4                       | Utility classes keep the UI consistent without a component library; no runtime CSS-in-JS.                                                                                              |
| Ethereum            | viem 2                               | Modern, typed, tree-shakeable. Gives ABI encode/decode, typed data, signing, RPC clients, chain definitions and OP-stack fee helpers.                                                  |
| Key derivation      | @scure/bip39, @scure/bip32           | Audited, dependency-free BIP-39 and BIP-32 by the author of noble-crypto.                                                                                                              |
| Password hashing    | @noble/hashes (scrypt)               | Audited scrypt, runs in a service worker (no WASM needed).                                                                                                                             |
| Encryption          | Web Crypto AES-256-GCM               | Built into the browser, fast, non-extractable keys.                                                                                                                                    |
| Bundler             | Vite 8                               | Fast builds, multi-page input (popup, approval, background), library mode for content scripts.                                                                                         |
| Package manager     | pnpm 11 workspaces                   | Strict dependency isolation; one lockfile for the monorepo.                                                                                                                            |
| Tests               | Vitest 5                             | Same transform pipeline as Vite, fast, Jest-compatible API.                                                                                                                            |
| Lint/format         | ESLint 10 (flat config) + Prettier 3 | Standard; a custom lint rule forbids rendering raw HTML.                                                                                                                               |
| Runtime for scripts | Node 20+ (developed on Node 25)      | Data scripts use `fetch`, `node:zlib` (gzip and ZSTD) and run `.ts` files directly.                                                                                                    |

---

## 3. Libraries, one by one

### Runtime libraries (shipped inside the extension)

| Library              | Used in      | What for                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `viem`               | all packages | ABI encoding/decoding (`decodeAbiParameters`, `encodeAbiParameters`, `encodeFunctionData`), selectors (`toFunctionSelector`), signature parsing (`parseAbiItem`), typed-data validation and signing, address checksums (`getAddress`, `isAddress`), public and wallet RPC clients with `fallback` transport and Multicall3 batching, chain definitions (`viem/chains`), private-key accounts (`viem/accounts`), OP-stack L1-fee estimation (`viem/op-stack`). |
| `@scure/bip39`       | vault        | Generate, validate and convert recovery phrases to a seed (English wordlist).                                                                                                                                                                                                                                                                                                                                                                                 |
| `@scure/bip32`       | vault        | HD key derivation along `m/44'/60'/0'/0/{index}`.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `@noble/hashes`      | vault        | scrypt to turn the password into the vault key. Also keccak-256 in the data scripts.                                                                                                                                                                                                                                                                                                                                                                          |
| `react`, `react-dom` | extension    | Popup and approval window UI.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `uqr`                | extension    | Draws the receive-address QR code as SVG; tiny and dependency-free.                                                                                                                                                                                                                                                                                                                                                                                           |

### Build and development libraries

| Library                                                                                                       | What for                                                                                  |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `vite`                                                                                                        | Builds extension pages and the background worker; builds content scripts as IIFE bundles. |
| `@vitejs/plugin-react`                                                                                        | JSX and React fast refresh for Vite.                                                      |
| `tailwindcss`, `@tailwindcss/vite`                                                                            | Tailwind 4 compiled by its Vite plugin.                                                   |
| `typescript`                                                                                                  | Type checking (`tsc --noEmit`). Vite only strips types; `pnpm typecheck` checks them.     |
| `@types/chrome`                                                                                               | Types for the `chrome.*` extension APIs.                                                  |
| `@types/react`, `@types/react-dom`, `@types/node`                                                             | Types for React and Node scripts.                                                         |
| `vitest`                                                                                                      | Unit tests.                                                                               |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-config-prettier`, `globals` | Linting.                                                                                  |
| `prettier`                                                                                                    | Formatting (single quotes, semicolons, trailing commas, width 100).                       |
| `hyparquet`                                                                                                   | Reads Sourcify's Parquet export over HTTP range requests, only for the data scripts.      |

There are deliberately no UI component libraries, no state-management libraries, no icon
packs and no analytics. Every dependency in a wallet is attack surface.

---

## 4. Repository layout

```
crypt-wallet/
├── apps/
│   └── extension/                 The Chrome extension
│       ├── public/manifest.json   MV3 manifest (permissions, content scripts, CSP)
│       ├── public/icons/          PNG icons (generated by scripts/build-icons.mjs)
│       ├── public/data/           selectors.bin.gz + meta (generated, git-ignored)
│       ├── popup.html             Toolbar popup page
│       ├── approval.html          Approval window page (dapp requests)
│       ├── vite.config.ts         Builds popup, approval, background
│       ├── scripts/build.mjs      Runs Vite for pages, then builds content scripts
│       └── src/
│           ├── background/        Service worker: keyring, RPC, dapp requests, approvals
│           ├── inpage/            EIP-1193 provider injected into web pages (MAIN world)
│           ├── content/           Bridge between page and background (ISOLATED world)
│           ├── popup/             Popup UI (React) and shared UI building blocks
│           ├── approval/          Approval window UI (React)
│           └── shared/            Types and helpers used by more than one part
├── packages/
│   ├── vault/                     Recovery phrase, HD keys, encrypted vault, keyring
│   ├── networks/                  Built-in networks, tokens, custom networks, snapshots
│   └── decoder/                   Offline calldata / message / typed-data decoding + warnings
├── scripts/
│   ├── build-icons.mjs            Renders all icons from the infinity sign, no image libraries
│   └── data/                      Builds the offline datasets (selectors, chains, tokens)
├── data/                          Dataset docs; raw/ holds git-ignored download caches
├── plan.md                        Original plan and decisions
├── README.md                      Short overview, setup and commands
├── RELEASING.md                   Building and publishing a release
├── PRIVACY.md                     Privacy policy (linked from the store listing)
└── Dev.md                         This file
```

Why a monorepo with packages? The vault, networks and decoder have no dependency on Chrome.
Keeping them as plain TypeScript packages makes them easy to unit-test in Node, impossible to
accidentally couple to the UI, and reusable (for example, the data scripts import the
decoder's selector-database encoder directly).

Packages point `main` at `./src/index.ts`: there is no separate build step for packages.
Vite and Vitest compile them from source as part of the app.

---

## 5. Build it step by step

### 5.1 Prerequisites

- Node 20 or later (the project was developed on Node 25).
- pnpm (`npm install -g pnpm`), version 11.
- Google Chrome 116 or later.
- About 3 GB of download budget if you build the full selector database (section 13).

### 5.2 Install

```powershell
pnpm install
```

This installs every workspace (`apps/*`, `packages/*`) from the single `pnpm-lock.yaml`.

### 5.3 Build the offline data

The chain and token snapshots are committed, so you only need the selector database:

```powershell
pnpm data:selectors
```

The first run takes about 10 minutes (it reads ~2.6 GB of Sourcify data with range requests).
Later runs take about a minute because usage counts are cached in `data/raw/usage.bin`.
Skip this step if you only want to try the UI: the wallet still decodes common functions with
its built-in signature set, and the build prints a warning.

To refresh everything: `pnpm data:all` (chains, tokens, selectors).

### 5.4 Check and test

```powershell
pnpm typecheck
```

```powershell
pnpm lint
```

```powershell
pnpm test
```

Live tests that hit real RPCs and Sourcify are opt-in:

```powershell
$env:LIVE='1'; pnpm test networks.live contracts.live
```

### 5.5 Build the extension

```powershell
pnpm build
```

What happens (see `apps/extension/scripts/build.mjs`):

1. `dist/` is deleted.
2. If `public/data/selectors.bin.gz` is missing, a warning is printed.
3. Vite builds the **pages and background** using `vite.config.ts`:
   - inputs: `popup.html`, `approval.html`, `src/background/index.ts`;
   - the background is written to `dist/background.js` (the manifest names it);
   - everything else goes to `dist/assets/[name]-[hash].js`;
   - no module-preload polyfill, because the extension CSP forbids inline scripts;
   - production builds are minified with no source maps.
4. Vite builds **`inpage.js` and `content.js`** separately in library mode as IIFE (classic
   scripts), because Chrome cannot load content scripts as ES modules.
5. `public/` (manifest, icons, data) is copied into `dist/`.

`pnpm dev` does the same in watch mode, unminified, with inline source maps.

### 5.6 Load it in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose `apps/extension/dist`.
4. After each rebuild, click the reload icon on the extension card. Reload open dapp tabs too,
   so they get the new content scripts.

### 5.7 Try it with a dapp

Open https://remix.ethereum.org, choose **Injected Provider** under "Environment" and pick
Anfinia. Use testnets or a local node (Anvil, Hardhat) and test accounts only.

For a local node: Settings → Networks and RPCs → Add a network, with RPC `http://127.0.0.1:8545`
and its chain ID. `http://` is allowed only for localhost.

---

## 6. Architecture: how the pieces talk

```
 Web page (dapp)
   │  window.ethereum / EIP-6963 provider          (inpage.js, page's own JS world)
   │  window.postMessage
   ▼
 Content script                                    (content.js, isolated world, top frame)
   │  chrome.runtime.sendMessage
   ▼
 Background service worker                         (background.js)
   │  keyring, RPC clients, decoder, permissions, approval queue
   │
   ├─► chrome.windows.create → Approval window     (approval.html, React)
   │       user confirms → chrome.runtime.sendMessage('approval:resolve')
   │
   ├─◄ Popup                                        (popup.html, React)
   │       chrome.runtime.sendMessage('state:get', 'tx:prepare', …)
   │
   └─► chrome.tabs.sendMessage → content script → page  (accountsChanged / chainChanged)
```

Rules that shape the design:

- **Secrets live only in the background.** The popup, approval window and web pages never
  see the recovery phrase (except the reveal screen, after a password), private keys or the
  vault key. They send requests by name and get results back.
- **The background never trusts a caller's claims.** Dapp requests carry the origin Chrome
  reports, not what the page says. UI requests are accepted only from the extension's own
  pages.
- **What gets signed is exactly what was shown.** The background prepares the transaction,
  the user sees it, and the background signs those same fields. The UI refers to it by ID.

### 6.1 The UI ↔ background protocol

`src/shared/messages.ts` defines every method as `{ params, result }` in one type map, for
example `'tx:prepare': { params: SendInput; result: PreparedTx }`. The `call(method, params)`
helper is fully typed from that map. The background has one handler per method
(`handlers` in `src/background/index.ts`), checked against the same map, so adding a method
without a handler is a type error.

Methods: `state:get`, `onboarding:generate`, `onboarding:create`, `wallet:unlock`,
`wallet:lock`, `wallet:revealMnemonic`, `wallet:resetWithPhrase`, `account:add`,
`account:select`, `account:rename`, `network:select`, `network:add`, `network:remove`,
`network:setRpc`, `network:detectChainId`, `prefs:update`, `decoder:status`, `balances:get`, `token:lookup`,
`token:add`, `token:remove`, `tx:prepare`, `tx:confirm`, `tx:discard`, `tx:setFees`, `activity:get`,
`activity:details`, `approval:next`, `approval:resolve`, `approval:setFees`, `approval:ping`,
`sites:list`, `sites:revoke`, `sites:setAccounts`.

Most mutating methods return the new `WalletState`, which the UI swaps in. The popup also
listens to `chrome.storage.onChanged` so changes made elsewhere (a dapp switching network,
auto-lock, another popup) show up at once.

Errors: `VaultError` and `SendError` messages are shown to the user as-is (they are written
for users). Any other error under 200 characters is shown too; longer ones become
"Something went wrong" and are logged.

---

## 7. Package: vault (keys and encryption)

`packages/vault/src/`. No Chrome code; fully unit-tested.

### 7.1 Recovery phrase (`mnemonic.ts`)

- `generateMnemonic(12 | 24)`: 128 or 256 bits of entropy, English BIP-39 wordlist, via
  `@scure/bip39`.
- `normalizeMnemonic`: trim, lowercase, collapse any whitespace (pasted phrases often contain
  newlines).
- `isValidMnemonic`: word count must be 12/15/18/21/24, every word in the list, checksum valid.
- `unknownWords`: words not in the list, for hints in the import form.
- `mnemonicToSeed`: the 64-byte BIP-39 seed (no passphrase).

### 7.2 HD accounts (`hd.ts`)

- Path `m/44'/60'/0'/0/{index}`, the same as MetaMask, so an imported phrase shows the same
  addresses.
- Up to 1,000 accounts (`MAX_ACCOUNTS`).
- `derivePrivateKey` derives with `@scure/bip32`, converts to hex, then wipes the
  intermediate byte buffers. The hex string itself can't be wiped (JavaScript strings are
  immutable).

### 7.3 Encryption (`crypto.ts`)

- **Key derivation:** scrypt with N = 2^17, r = 8, p = 1, 32-byte key, 32-byte random salt.
  This uses 128 MiB of memory and takes about 0.5–1.5 s, which makes guessing passwords
  offline expensive. The password is NFKC-normalised first, so the same password typed on
  different keyboards gives the same key.
- **Bounds on stored parameters:** when a vault is read, N must be a power of two between
  2^10 and 2^20, r = 8, p = 1, salt 32 bytes. A tampered vault can't downgrade the KDF to
  something trivial or ask for absurd memory. (2^10 exists only so tests run fast.)
- **Cipher:** AES-256-GCM through Web Crypto, 12-byte random IV per encryption, key imported
  as non-extractable. Decryption failure (wrong password or tampered data) is the same
  `InvalidPasswordError` by design.

### 7.4 Vault format (`vault.ts`)

What is stored in `chrome.storage.local` under `vault`:

```json
{
  "format": "anfinia-vault",
  "version": 1,
  "kdf": { "name": "scrypt", "N": 131072, "r": 8, "p": 1, "dkLen": 32, "salt": "<base64>" },
  "cipher": "aes-256-gcm",
  "ciphertext": { "iv": "<base64>", "data": "<base64, includes GCM tag>" }
}
```

- The header (format, version, KDF parameters, cipher) is passed to AES-GCM as **additional
  authenticated data**, so changing any of it makes decryption fail.
- The encrypted payload is `{ version: 1, mnemonic, accountCount }`. It's validated after
  decryption (shape, valid phrase, account count in range).
- Password policy: at least 8 characters (`MIN_PASSWORD_LENGTH`).
- `revealMnemonic` always asks for the password, even while unlocked.
- `changePassword` re-encrypts with a fresh salt.

### 7.5 Keyring (`keyring.ts`)

The unlocked wallet, held only in the background:

- `Keyring.create(password, mnemonic)` → new vault + keyring.
- `Keyring.unlock(vault, password)`.
- `Keyring.unlockWithSessionKey(vault, key)` → restores after a service-worker restart.
- `exportSessionKey()` → the raw vault key (base64), stored only in `chrome.storage.session`.
- `getAccounts()`, `addAccount()` (overlapping calls run one after another, so a double click
  can't derive the same account twice), `getSigner(address)` (a viem account, created per
  signing call), `lock()` (wipes the seed and key bytes).

---

## 8. Package: networks

`packages/networks/src/`.

### 8.1 Built-in networks (`chains.ts`)

Ethereum, Base, Arbitrum One, OP Mainnet, Polygon, plus Sepolia and Base Sepolia as testnets.
Each has two free public RPCs tried in order (viem `fallback`), an explorer, and flags:
`testnet`, and `opStack` (Base, OP Mainnet, Base Sepolia), which adds the L1 data fee to fee
estimates. Ethereum is the default.

The RPCs were checked one by one (`networks.live.test.ts` verifies each returns the right
`eth_chainId`). RPCs that failed during development (llamarpc, polygon-rpc.com, a Sepolia drpc
endpoint) were replaced.

`explorerLink(url, 'tx' | 'address', value)` builds explorer links.

### 8.2 Default tokens (`tokens.ts`)

A short hand-checked list: USDC, USDT, DAI, WETH and WBTC on Ethereum, and USDC/WETH on the
L2s. Symbols and decimals are checked on-chain by the live tests. These are the only tokens
treated as "well-known".

**Copycat detection.** `impersonatedToken(chainId, address, symbol)` reports a token that
uses a well-known symbol (USDC, USDT, DAI, WETH, WBTC, ETH) without being the verified token
on that chain. It compares a _skeleton_ of the symbol (`symbolSkeleton`): NFKC-normalised,
upper-case, Cyrillic/Greek look-alike letters mapped to Latin, 0→O, 1→I, and everything but
A–Z/0–9 removed. So "usdc", "U.S.D C" and "USDС" (Cyrillic С) all match USDC, while "USDC.e"
does not.

### 8.3 Custom networks and RPCs (`custom.ts`)

- `parseRpcUrl`: https only, except `http://` for `localhost`, `127.0.0.1` and `[::1]`; no
  `user:password@`.
- `parseExplorerUrl`: https only.
- `parseChainId`: decimal or hex, positive safe integer.
- `parseNetworkInput`: validates a whole network form (or a dapp's
  `wallet_addEthereumChain`), cleaning names with `cleanName`.
- `cleanName(s, max, ellipsis?)`: strips control, zero-width and bidi-override characters,
  trims, caps by code point (never cuts an emoji in half).
- `customToNetwork`, `withRpcOverride` (your own RPC for a built-in network; only that RPC is
  used, for privacy), `toNetworkInfo` (JSON-safe summary for the UI), `MULTICALL3_ADDRESS`.

### 8.4 Snapshots (`known-chains.ts`, `listed-tokens.ts`)

- `lookupKnownChain(chainId)`: names and currencies of ~2,800 EVM chains (binary search over a
  sorted array), used to describe and sanity-check chains a dapp asks to add. No RPC URLs.
- `listedToken(chainId, address)`: symbol and decimals of common tokens on Ethereum (and some
  on Arbitrum), saving an RPC call. Being listed is **not** a mark of trust.

Both are exported as separate entry points (`@anfinia/networks/known-chains`,
`/listed-tokens`) so the large JSON is only bundled where it is used.

---

## 9. Package: decoder (plain-language transactions)

`packages/decoder/src/`. No network code: anything that needs on-chain data goes through a
`Resolver` the caller provides. That keeps the decoder pure and testable.

### 9.1 Decoding pipeline (`decode.ts`)

For a transaction `{ chainId, to, data }`:

- no `to` → **deploy** (bytecode size shown);
- no data → **native transfer**;
- otherwise `decodeCall`, where the first match wins:
  1. **Known contract with a bundled ABI** (`contracts.ts` + `abis.ts`: Uniswap V2/V3/
     SwapRouter02/Universal Router, Permit2, WETH, Multicall3, Seaport, 1inch, 0x) →
     confidence `verified`.
  2. **Token standards** ERC-20, ERC-721, ERC-1155, valid on any contract → `standard`.
  3. **Selector index** (the offline database, then the built-in starter set) → `guessed`.
  - nothing matched → **unknown** (shows the selector and a warning).

**The round-trip rule.** A candidate counts only if decoding the arguments and re-encoding
them reproduces the calldata exactly. This rejects most wrong guesses (a selector collision
almost never also matches the argument layout). Known/standard ABIs may tolerate trailing
bytes (some apps append tracking data); guesses never do. Other candidates that also match are
listed as `alternatives` and trigger an "ambiguous signature" warning.

**Nested calls.** `multicall(bytes[])`, Multicall3 `aggregate`/`aggregate3` and Universal
Router `execute(commands, inputs)` are expanded, up to 3 levels deep. Universal Router
commands (`universal-router.ts`) are decoded per byte: V3/V2 swaps, wrap/unwrap ETH, Permit2
transfers and permits, sweep, pay portion and more, including the "may fail" flag and V3 path
decoding.

`decodeWithSignatures` runs the same strict check on signatures from elsewhere (the optional
online lookup) and never trusts a source's claimed selector.

### 9.2 Signature lookup (`signatures.ts`, `selector-db.ts`)

- The **starter set** contains every function in the bundled ABIs plus about 20 common extras
  (`mint`, `burn`, `claim`, `deposit`, `stake`, `setApprovalForAll`, `multicall`, …).
- The **offline database** (`AWSEL001`, section 13) is loaded once by the background and
  installed with `setSelectorDb`. Lookups binary-search a sorted array of selectors; parsed
  signatures are cached (up to 5,000).
- Database candidates (ranked by verified usage) come first, then the starter set.

### 9.3 Describing (`interpret.ts`)

`describeTransaction(result, ctx, resolver, to)` returns `{ summary, warnings }`. A
`Describer` collects warnings (deduplicated, sorted danger → warning → info) and formats
names and amounts:

- names: "you", "Account 2 (yours)", known contract names, token names, otherwise
  `0x1234…abcd`;
- amounts: `formatAmount` truncates (never rounds up) and groups thousands; values at or
  above 2^128 show as "unlimited";
- unknown tokens show raw units with a warning.

Recognised functions include ERC-20 `transfer`, `transferFrom`, `approve`,
`increaseAllowance`, `decreaseAllowance`; NFT `transferFrom`, `safeTransferFrom`,
`setApprovalForAll`; WETH `deposit`/`withdraw`; Permit2 `approve`; Uniswap V2/V3/SwapRouter02
swaps; Universal Router steps; and batches.

Warnings (examples):

| Level   | When                                                                                                                                                                                                                                                                                                                                                                        |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| danger  | Sending tokens to the token contract itself; approving a **personal account** (not a contract) as spender; approve-all NFTs to a personal account; swap output going to someone else; a signature for a different chain; hidden or direction-changing characters in text; a sign-in request for a different website, or a malformed one; a 32-byte hash to `personal_sign`. |
| warning | Unlimited approvals; approve-all NFTs; unknown/undecodable call; ambiguous signature; copycat token; typed data that names no network; marketplace (Seaport) orders.                                                                                                                                                                                                        |
| info    | Function name guessed; recipient is a contract; spender/recipient is another account in this wallet.                                                                                                                                                                                                                                                                        |

Your own accounts (any account in the wallet, not just the signer) are never flagged as
suspicious recipients or spenders. An EIP-7702 delegated account (`0xef0100…` code) counts as a
personal account (`isContractCode`).

### 9.4 Messages and typed data (`message.ts`, `typed-data.ts`)

- `personal_sign`: shows UTF-8 text if readable, otherwise the hex. Parses **Sign-In with
  Ethereum** (EIP-4361) and compares its domain with the requesting site.
- EIP-712: `parseTypedData` validates the JSON against its own types with viem. The domain
  may only use the standard fields, and a site's `EIP712Domain` must list exactly the fields
  in the domain: viem signs only the listed ones, so anything else would be shown but not
  signed. Recognises
  ERC-2612 and DAI permits, Permit2 (`PermitSingle`, `PermitBatch`, `PermitTransferFrom`) and
  Seaport orders, and describes them ("Allow X to spend unlimited USDC until …").
  `typedMessageFields` turns the message into a field tree for display.
- `hasHiddenChars` / `revealHidden` find and visibly mark hidden characters (`[U+202E]`).

### 9.5 Types (`types.ts`, `values.ts`)

`DecodeResult`, `DecodedCall` (with `confidence`, `params`, `inner`, `steps`, `alternatives`),
`DecodedValue` (address, number, bool, string, bytes, array, tuple), `Warning`, `Description`.
All values are JSON-safe (big numbers as decimal strings) so they can be sent to the UI.

---

## 10. The extension: background service worker

`apps/extension/src/background/`. One ES-module service worker. MV3 stops idle workers after
about 30 s, so nothing important may live only in memory.

| File                  | Responsibility                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.ts`            | Wiring: message listeners for the UI and dapps, one handler per UI method, error-to-message mapping. Sets session storage to trusted contexts only.                                                                                                                                                                                                                                                    |
| `session.ts`          | Keyring lifecycle: unlock, lock, auto-lock alarm (`chrome.alarms`), restore after a worker restart from the session key.                                                                                                                                                                                                                                                                               |
| `store.ts`            | All `chrome.storage` access: vault, prefs, custom tokens, activity (last 200), session key.                                                                                                                                                                                                                                                                                                            |
| `serial.ts`           | `serialized(key, fn)`: read-modify-write updates of one storage key run one at a time, so overlapping updates are never lost.                                                                                                                                                                                                                                                                          |
| `network-registry.ts` | Built-in + custom networks + RPC overrides, kept in memory and in sync with storage, so lookups stay synchronous.                                                                                                                                                                                                                                                                                      |
| `rpc.ts`              | Cached viem public clients per chain (fallback over the network's RPCs, 10 s timeout, Multicall3 batching where deployed); `multicallCompat` (falls back to single calls on chains without Multicall3, e.g. local nodes); `verifyRpc` (the RPC must answer `eth_chainId` with the expected chain; also detects Multicall3).                                                                            |
| `tokens.ts`           | Token list per chain (defaults + custom), token lookup by contract, balances.                                                                                                                                                                                                                                                                                                                          |
| `resolve.ts`          | The decoder's `Resolver`: token info (custom list → offline snapshot → on-chain `symbol`/`decimals`/ERC-165), labels, contract-or-not, own accounts; cached per worker.                                                                                                                                                                                                                                |
| `send.ts`             | Popup send flow: `prepareSend` (reads that don't depend on each other run at once: balances, recipient code, fees, token lookup and balance, then gas and L1 fee together; validate recipient incl. checksum, balances, gas estimate with 20% headroom for contract calls, EIP-1559 fees, OP-stack L1 fee, warnings) → `confirmSend` (signs exactly the prepared fields; single use; 5-minute expiry). |
| `activity.ts`         | Activity list per account and chain; refreshes pending transactions from receipts.                                                                                                                                                                                                                                                                                                                     |
| `receipt.ts`          | One transaction's receipt for the details screen: status, fee, block, time, confirmations, and token/NFT transfers decoded from the event logs.                                                                                                                                                                                                                                                        |
| `provider.ts`         | EIP-1193 dispatch for dapps: accounts, permissions, chain switch/add, signing, read-only passthrough to the RPC.                                                                                                                                                                                                                                                                                       |
| `dapp-sign.ts`        | `eth_sendTransaction`, `personal_sign`, `eth_signTypedData_v3/v4`: validate, decode, describe, queue for approval, sign on confirm.                                                                                                                                                                                                                                                                    |
| `approvals.ts`        | The approval queue and window: one window, one request at a time, queue limits, reject-all when the window closes.                                                                                                                                                                                                                                                                                     |
| `permissions.ts`      | Per-site permissions (which accounts a site may see). Re-approving a site that is already connected (for example after the wallet locked) keeps the date it first connected.                                                                                                                                                                                                                           |
| `events.ts`           | Remembers which tabs use the provider (in session storage) and pushes `accountsChanged` / `chainChanged` to them.                                                                                                                                                                                                                                                                                      |
| `selector-db.ts`      | Loads `data/selectors.bin.gz` once (gzip via `DecompressionStream`).                                                                                                                                                                                                                                                                                                                                   |
| `online-lookup.ts`    | Optional, off by default: asks Sourcify's API about one unknown selector (only the selector is sent).                                                                                                                                                                                                                                                                                                  |
| `rpc-errors.ts`       | EIP-1193 error helpers.                                                                                                                                                                                                                                                                                                                                                                                |

### 10.1 Staying unlocked across worker restarts

On unlock, the raw vault key is written to `chrome.storage.session`: memory-only, cleared when
the browser closes, and (via `setAccessLevel('TRUSTED_CONTEXTS')`) unreadable by content
scripts. After a restart, `getKeyring()` rebuilds the keyring from it. Lock and auto-lock
delete it. The auto-lock alarm is reset by UI requests that act (send, sign, change a setting,
…), not by the ones pages make on their own (timed refreshes, the approval window's
keep-alive, plain reads: `PASSIVE` in `background/index.ts`), so a wallet tab left open still
locks.

### 10.2 Dapp transaction flow (`dapp-sign.ts`)

1. `from` must be an account the site was given.
2. A `chainId` in the request must match the wallet's network.
3. `to`, `data`/`input`, `value`, `gas` are validated as hex quantities.
4. In parallel: gas estimate (simulates the transaction), fees, balance, OP-stack L1 fee, and
   the selector database load. A failed simulation is a danger warning (if the dapp gave a
   gas limit) or an error.
5. Decode and describe; optional online lookup for unknown selectors.
6. Queue for approval; on Confirm, sign and broadcast those exact fields and record the
   activity. Errors show in the approval window and go back to the dapp.

### 10.3 Read-only passthrough

`eth_call`, `eth_estimateGas`, `eth_getBalance`, `eth_getLogs` and other read methods go
straight to the active network's RPC without asking, like other wallets. Node error codes and
revert data are kept so dapps can show revert reasons.

`eth_sign` (signs a raw hash) is **disabled**. `eth_signTransaction` and the old
`eth_signTypedData` (v1) are unsupported.

---

## 11. The extension: dapp provider (inpage + content script)

### 11.1 Why two scripts

Pages can only see a provider object in their own JavaScript world, but extension APIs
(`chrome.runtime`) exist only in the isolated world. So:

- **`inpage.js`** runs in the page's world (`"world": "MAIN"` in the manifest) at
  `document_start`. It creates the provider and talks to the content script with
  `window.postMessage`. It holds no secrets and trusts nothing.
- **`content.js`** runs in the isolated world, relays requests to the background and events
  back to the page.

Both run in the **top frame only** (`all_frames: false`), and the background also rejects
requests not from frame 0, so embedded iframes can't use the wallet.

### 11.2 The provider (`src/inpage/provider.ts`)

- EIP-1193 `request`, `on`/`once`/`removeListener`/`off`, `isConnected`, legacy `enable`.
- Emits `connect`, `chainChanged`, `accountsChanged`, `disconnect`.
- Until it knows the chain, the provider asks for `eth_chainId` after a request to learn it and
  emit `connect`. Only one such check is in flight at a time, so a dapp firing many requests
  while it loads doesn't trigger one extra round-trip per request.
- Plain, extensible object, `isAnfinia: true`. It is deliberately **not frozen**: dapps written
  for MetaMask add their own properties to the provider (Uniswap sets
  `autoRefreshOnNetworkChange = false`), and on a frozen object that throws in strict mode and
  stops the page loading.
- **EIP-6963:** announces `{ uuid, name, icon, rdns }` with the provider on load and on every
  `eip6963:requestProvider`. This is how Remix and other modern dapps list several wallets.
  (The `rdns` `io.github.anfinia` is a placeholder; replace it with a domain you own.)
- **`window.ethereum`:** set only if no other wallet set it first. It is a writable,
  configurable property, so another wallet's plain `window.ethereum = provider` succeeds
  (a read-only property makes MetaMask log "error setting the global Ethereum provider"). The
  last wallet to assign wins; every wallet stays reachable through EIP-6963.

### 11.3 The bridge (`src/content/bridge.ts`)

- Accepts only messages from the same window with the right tag.
- Method names are capped at 100 characters; params are round-tripped through JSON, so only
  plain data leaves the page.
- Replies with `postMessage(msg, location.origin)`.
- Drops background events whose `origin` doesn't match the page (the tab may have navigated
  to another site).
- **Reloading or updating the extension** leaves the old content script in open tabs, cut off:
  `chrome.runtime.id` is gone and `sendMessage` throws "Extension context invalidated" at once.
  The bridge then answers every request with error 4900, "Anfinia was updated or reloaded.
  Refresh this page to reconnect.", and sends the page one `disconnect` event. Chrome only
  injects the new scripts when the page is reloaded.

---

## 12. The extension: popup and approval window

### 12.1 Popup (`src/popup/`)

- `App.tsx`: loads `WalletState`, then shows Onboarding, Unlock or Home.
- `wallet.tsx`: `WalletProvider` (the `run(method, params)` helper; re-syncs if the wallet
  auto-locked), `useAction` (busy flag + error), `useLoader` (data keyed by chain:address, so
  stale data from another account is never shown).
- `ui.tsx`: shared building blocks (Screen, Button, Input, Field, Banner, QR code, full
  address display).
- Screens:
  - **Onboarding:** create (12 or 24 words; you confirm the phrase by putting 3 hidden words back from shuffled buttons) or import (unknown
    words highlighted), then set a password.
  - **Unlock:** password; "Reset with recovery phrase" for a forgotten password.
  - **Expanded view:** the same popup UI opened in a browser tab (`popup.html?view=expanded`) from the ⤢ button in Home's header. `src/shared/expanded.ts` builds the URL, detects the mode, and focuses an already-open expanded tab instead of opening another (via `chrome.runtime.getContexts`, which needs no extra permission). Setup always happens in this tab, because a popup that closes when you click away is a poor place to write down a recovery phrase. The background opens it on first install (`chrome.runtime.onInstalled`, reason `install`), and while no wallet exists it clears the toolbar popup (`chrome.action.setPopup({ popup: '' })`), so clicking the icon fires `chrome.action.onClicked`, which opens or focuses the tab. Creating or resetting a wallet restores the popup; this is re-applied on every worker start, install and browser startup. As a fallback, if the popup does open without a wallet, `App.tsx` opens the tab and closes itself. `popup/main.tsx` adds the `expanded` class to `<body>`, and `styles.css` swaps the fixed 360×600 size for a centred, document-width column (640 CSS px, about 860 px on screen) at full window height and scales everything up with CSS `zoom` (1.35, set by `--expanded-zoom`; the height is divided by it so the page still ends at the window's bottom edge).
  - **Home:** account picker (add, rename), network picker (testnets hidden unless enabled;
    networks you added always shown), balances (refresh every 20 s), activity (refresh every
    6 s while something is pending), a manual refresh button left of the network picker
    (`screens/RefreshButton.tsx`: reloads balances, and activity if that tab is open; disabled
    while loading, then a tick if everything loaded; nothing spins), Send, Receive, Settings.
    The header is one compact 48 px row: account, then line-icon buttons for refresh and
    connected sites (globe), the network picker, open in a tab, and settings.
  - **Connected sites** (`screens/ConnectedSites.tsx`, from the globe in Home's header or from
    Settings): every site with permission, when it connected, an http warning, and which accounts
    it sees. **Edit** shows a checkbox per account, Save (`sites:setAccounts`) and Disconnect
    (`sites:revoke`). The background keeps only accounts of this wallet, refuses an empty list,
    keeps the original connection date, and sends the site `accountsChanged` at once.
  - **Send:** asset, recipient (full address, checksum checked), amount or Max → review screen
    with the exact fee → confirm.
  - **Editing the fee** (`screens/FeeEditor.tsx`, rules in `shared/fees.ts`): the review screen and
    the dapp transaction approval show "Max network fee … likely about …" with an **Edit** button.
    The editor page changes the max fee per gas and priority fee (in gwei) and the gas limit, with a
    live preview, the network's base fee and the suggested values, and "Use the suggested fee".
    Impossible settings can't be saved (gas under 21,000, tip above the max fee). Risky ones are
    allowed with warnings: gas below the estimate or a likely cost 5× the suggestion (both danger,
    which must be ticked off), a max fee below the base fee, or a worst case 10× the suggestion.
    Saving sends the settings to the background, which validates them, re-checks the balance,
    moves a "Max" amount to fit the new fee, and replaces what will be signed. On return the review
    starts afresh (Confirm waits 1 s; warnings need ticking again).
  - **Receive:** address, QR code, explorer link.
  - **Add token:** look up by contract address; copycat warning.
  - **Settings:** animations (minimal/off), auto-lock (1–1440 minutes), show testnets, online
    function lookup (off by default), reveal recovery phrase (password), connected sites
    (opens the same page), networks and RPCs, decoder status.
  - **Networks:** add custom networks, use your own RPC for built-ins, remove networks. Every row shows the full RPC URLs in the order they are tried, and the block explorer. In "Add a network" the chain ID is read from the RPC (`network:detectChainId` → `eth_chainId`) when the URL is pasted or the field loses focus, not on every keystroke, so half-typed addresses aren't contacted (`screens/useChainIdDetection.ts`). Answers for an earlier URL are ignored; Add is disabled while checking, when the typed ID disagrees with the RPC, or when the chain is already built in. Test networks are marked everywhere with the `TestnetBadge` component.
  - **Transaction details:** tapping a row in Activity opens its receipt (`screens/ActivityDetails.tsx`, data from `background/receipt.ts`, only for transactions in your own activity). The screen is dense (`Screen compact`: back arrow beside a smaller title) so that a plain transfer fits the 360×600 popup without scrolling. First comes the transaction hash with "Copy hash" and "View on explorer" (`ExplorerLink`); then status and time, tokens and NFTs moved (decoded from the receipt's `Transfer` / `TransferSingle` logs, at most 20, copycat tokens marked "not verified"; they are what the token contracts report), full From / To addresses, block and confirmations, the fee actually paid (including the L1 data fee on OP-stack networks), gas used and price, nonce and hash. A reverted transaction is explained and its amount struck through. "Not found yet" means the node knows neither the transaction nor a receipt (just sent, dropped or replaced); an RPC failure is reported as such, not as "not found". Unfinished transactions are re-checked every 6 s. Back returns to the Activity tab.
  - **Token details:** tapping a token in Home opens its details: balance, name, symbol, decimals, network, where it came from (built in or added by you), the full contract address with copy and explorer link, the copycat warning, and Send / Remove (Remove only for tokens you added).

### 12.2 Approval window (`src/approval/`)

A separate popup window opened by the background, 380×640, near the focused window:

- **Connect:** pick which accounts the site may see.
- **Switch network**, **Add network** (with the site-chosen RPC and checks against the
  bundled chain list).
- **Transaction:** summary, warnings, from/to, value, fee details, decoded call with a
  confidence badge (Known contract / Token standard / Guessed / Not decoded), nested calls or
  router steps.
- **Sign message** (with Sign-In with Ethereum details) and **Sign typed data** (app,
  contract, field tree).

Every screen shows the requesting site (with warnings for non-https and `xn--` look-alike
domains). Danger warnings need a checkbox before Confirm. Confirm buttons stay disabled for 1 s
after each request appears. If the wallet is locked, the window asks for the password first.
It pings the background every 20 s to keep the worker alive while you decide.

### 12.3 Styling

Tailwind 4 with CSS variables for colours and one duration token (120 ms). Only `transition-colors` and `transition-opacity` are used; `data-motion="off"` on the root (from Settings) and `prefers-reduced-motion` turn all transitions off.

**Design language.** A white page, a soft grey card with large rounded corners, and inside it large bold titles with a muted subtitle, labelled fields, and one main button at the bottom. Corners are rounded but never fully round: cards `rounded-3xl` (24 px), inputs, buttons, boxes and rows `rounded-xl` (12 px), small icon buttons `rounded-lg`. There are three surface levels, all CSS variables: `bg` (the page, and the white inputs, rows and chips that sit on the card), `surface` (the card), and `surface-2` (confirmation boxes and hover states inside the card). The primary button is solid `fg` on `bg` (black in light mode, white in dark mode).

**Building blocks (`popup/ui.tsx`).** `CopyAndExplore` is the pair under every address or hash (receipt, token details, Receive, Sent): Copy, plus "View on explorer" (`ExplorerLink`, styled as the main button) when the network has an explorer. `Button` (variants primary, secondary, danger, ghost), `Field`, `Input`, `PasswordInput` (with a show/hide eye), `CheckBox` (the darker confirmation box), `TextArea`, `Banner`, and `Screen` (back arrow, title, optional subtitle, scrolling content, footer). `Button` and `Input` skip their default height, padding or text size when the caller sets one, because two conflicting Tailwind classes on one element are resolved by stylesheet order, not by the order in `className`.

**Frame (`popup/AppFrame.tsx`).** In the expanded view it adds a top bar (wordmark left, theme switch right) and centres the card (at most 30 rem wide, up to 52 rem tall). In the toolbar popup and the approval window there is no top bar and the card fills the window with a small margin, so every screen looks the same at 360 px wide. The expanded view scales everything up with CSS `zoom` (1.2, `--expanded-zoom`; the height is divided by it so the page still ends at the bottom edge).

**Theme.** The theme is a pref (`system` | `light` | `dark`, default `system`); `App.tsx` and the approval app write it to `<html data-theme>`, and `styles.css` defines the dark palette for `data-theme='dark'` and, when no theme is forced, for `prefers-color-scheme: dark`. The switch (`ThemeSelect.tsx`) is three symbol buttons: sun, moon and half-circle (match system).

**Welcome page (`screens/Welcome.tsx`).** A full-page landing with the wordmark, two buttons, a theme switch top-right and a low-poly infinity sign at the bottom. The sign (`screens/infinity.ts`) is generated geometry: a lemniscate spine, a ribbon along it with a raised centre line, cut into triangles. Each triangle is shaded from its facing against a light direction, and triangles are sorted by depth so one strand passes over the other at the crossing. `Welcome.tsx` draws them as SVG polygons, mixing the accent and `--color-facet-shadow` colours with `color-mix`.

---

## 13. Offline data: how it was obtained

The wallet decodes without network lookups by shipping three datasets. Full details are in
[data/README.md](data/README.md); this section explains the reasoning.

### 13.1 Function selectors (Sourcify): the big one

**The problem.** Calldata starts with a 4-byte _selector_: the first 4 bytes of
`keccak256("transfer(address,uint256)")`. To name an unknown function you need a big table
from selector to signature text. Public databases (4byte.directory, openchain, Sourcify) hold
millions of entries, but many are junk, and scammers deliberately register fake signatures
that collide with popular selectors.

**The source.** Sourcify publishes its whole database as a Parquet export at
`https://export.sourcify.dev` (format v2). Two tables are used:

- `v2/signatures/`: the signature texts (about 10 million, ~130 MB).
- `v2/compiled_contracts_signatures/`: which verified compilations use which signature
  (hash and type columns only, ~2.4 GB).

Sourcify's signature table already merges the old openchain.xyz data, 4byte.directory data and
signatures extracted from verified contracts.

**Why usage counts matter.** A signature used by many _verified_ contracts is almost
certainly real. Junk and scam collisions are used by few or none. Counting verified uses is
what separates `transfer(address,uint256)` from a fake that shares its selector.

**How the script works** (`scripts/data/build-selectors.mjs`, run with `pnpm data:selectors`):

1. **List the bucket.** `listBucket` pages through the export bucket's XML listing (a Google Cloud Storage
   bucket, queried with the S3-compatible `list-type=2` API) to find every Parquet file under
   each prefix.
2. **Phase A: usage counts.** For every file under `compiled_contracts_signatures/`, read only
   the `signature_hash_32` and `signature_type` columns. `hyparquet` fetches just those byte
   ranges with HTTP range requests (row group by row group), not the whole file. ZSTD pages are
   decompressed with Node's built-in `zstdDecompressSync`. Rows whose type isn't `function`
   (events, errors) are skipped. Each function is counted in a custom open-addressing hash
   table keyed by the first 8 bytes of its hash (16.7M slots, three `Uint32Array`s, ~200 MB),
   with 8 files in parallel and retries with exponential backoff. The table is saved to
   `data/raw/usage.bin` so later runs skip this phase (`--refresh` rebuilds it).
3. **Phase B: signature texts.** For every file under `signatures/`, read the `signature`
   column. For each text:
   - check it is a well-formed function signature with valid Solidity ABI types (name pattern,
     balanced parentheses, `uint8`…`uint256` in steps of 8, `bytes1`…`bytes32`, tuples,
     arrays, at most 400 characters);
   - hash it with keccak-256 (`@noble/hashes`) and look up its verified-use count;
   - keep it only if it is a function used by at least `--min-count` (default 10) verified
     contracts.
4. **Rank per selector.** Up to `--max-per-selector` (default 3) candidates per selector,
   ordered by: real-looking names before junk-looking names (a regex catches typical spam:
   long digit runs, `_tg_`, `func_123`, hex-like names, `$$`, `___`), then more verified uses,
   then shorter text. If a real name exists, junk alternatives are dropped.
5. **Encode and write.** `encodeSelectorDb` (imported straight from
   `packages/decoder/src/selector-db.ts`, so the writer and reader can't drift) produces the
   `AWSEL001` format, gzipped at level 9, to `apps/extension/public/data/selectors.bin.gz`,
   plus `selectors.meta.json` (counts, thresholds, build time).

**The `AWSEL001` format** (little-endian):

```
magic "AWSEL001" (8 bytes) | u32 count | u32 blobSize
u32[count]       selectors, ascending
u32[count + 1]   offsets into the blob
blob             per selector: its ranked signatures joined by "\n" (UTF-8)
```

Lookup is a binary search over the selector array, then a slice of the blob. No parsing of the
whole file, no per-entry objects: the 724k-entry database is about 25 MB in memory.

**Current build** (2026-11-23): 10,000,000 texts read; 69,245 malformed; 5,379,100 not
functions or unused; 3,827,434 below 10 uses; **724,133 selectors / 724,208 signatures kept**;
25 MB raw, **10.9 MB gzipped**. Lower thresholds give more coverage and bigger files:

| `--min-count` | Selectors | Gzipped size |
| ------------- | --------- | ------------ |
| 10 (default)  | 724k      | 11 MB        |
| 5             | 1.3M      | 21 MB        |
| 2             | 2.7M      | 43 MB        |
| 1             | 4.5M      | 73 MB        |

**Safety at runtime.** The wallet still applies the round-trip rule to every candidate (section
9.1). A wrong entry in the file can't produce a wrong decoding; at worst nothing is decoded,
and anything from the database is labelled "Guessed".

**License.** Sourcify's code is MIT; the dataset has no formal licence yet. A Sourcify member
wrote on [issue #2981](https://github.com/argotorg/sourcify/issues/2981) that they won't restrict it and that crediting Sourcify is
enough for now, so Settings → Transaction decoding credits them (see
[data/LICENSES.md](data/LICENSES.md)).

### 13.2 Chains (ethereum-lists/chains, MIT)

`pnpm data:chains` fetches `https://chainid.network/chains.json` and keeps per chain: ID, name,
short name, native currency, first explorer and a testnet flag (judged from the name only;
a faucet-based guess wrongly marked Gnosis as a testnet). RPC URLs are dropped on purpose.
Output: `packages/networks/src/data/chains.json` (committed).

### 13.3 Tokens (ethereum-lists/tokens, MIT)

`pnpm data:tokens` downloads the repository archive to `data/raw/tokens.tar.gz`, unpacks it with
`tar`, and keeps Ethereum and Arbitrum tokens: EIP-55 address, symbol, decimals, name.
Entries with bad addresses, decimals outside 0–36 or no symbol are skipped; text is cleaned of
hidden characters. Output: `packages/networks/src/data/tokens.json` (committed).

### 13.4 Icons

`node scripts/build-icons.mjs` renders every icon from the welcome page's low-poly infinity sign (it imports `screens/infinity.ts`), on a transparent background:

- `apps/extension/public/icons/icon-{16,32,48,128}.png`, the extension and toolbar icons;
- `assets/infinity-128.png`, the same 128 px image for store listings;
- `apps/extension/src/inpage/wallet-icon.ts`, a square SVG data URI that dapps show in their wallet list (EIP-6963). Do not edit it by hand.

Small sizes use fewer, larger triangles, a thicker ribbon and brighter colours, so the shape still reads on light and dark toolbars. PNGs are written by hand (triangles filled with 8×8 supersampling for smooth edges, then encoded with `deflateSync` and `crc32` from `node:zlib`), so there is no image library dependency. Re-run the script after changing the geometry.

---

## 14. Security model

| Threat                                            | Defence                                                                                                                                                                                                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stolen disk / storage                             | Only the encrypted vault is persisted. scrypt (128 MiB) + AES-256-GCM, header bound as AAD, KDF parameters bounded.                                                                                                                                  |
| Malicious web page                                | Sees only the provider. Origin comes from Chrome. Top frame only. Every signing request goes through the approval window; requests are capped (5 per site, 20 total).                                                                                |
| Content scripts reading secrets                   | Session storage is restricted to trusted contexts; UI methods accept only the extension's own pages.                                                                                                                                                 |
| Approving something different from what was shown | The background signs exactly the prepared/displayed fields. Fee edits are checked and applied by the background to what is shown; Confirm never carries values. Requests are resolved by ID. Confirm is disabled for 1 s after each request appears. |
| Blind signing                                     | `eth_sign` disabled; 32-byte hashes to `personal_sign` are danger.                                                                                                                                                                                   |
| Phishing sign-in                                  | SIWE domain compared with the site; malformed SIWE flagged.                                                                                                                                                                                          |
| Approval drainers                                 | Approvals and permits to personal accounts, unlimited approvals, approve-all NFTs, Permit2 and Seaport orders are flagged.                                                                                                                           |
| Text spoofing                                     | Hidden and bidi characters are flagged and shown as `[U+…]`; labels are cleaned; raw HTML rendering is banned by lint; look-alike (`xn--`) domains are flagged.                                                                                      |
| Fake tokens                                       | Copycat symbols (including look-alike letters) are flagged in reviews, Add token and the token list.                                                                                                                                                 |
| Malicious RPC from a site                         | https only, must answer the right `eth_chainId`, name/currency compared with the bundled chain list.                                                                                                                                                 |
| Cross-chain replay                                | Typed data for another chain is danger; typed data with no chain is a warning.                                                                                                                                                                       |
| Shown ≠ signed typed data                         | The domain shown must be exactly the domain signed (see 9.4), or the request is refused.                                                                                                                                                             |
| Disconnected site's waiting requests              | Disconnecting a site rejects its waiting requests; removing an account from it rejects that account's; Confirm checks the permission again before signing.                                                                                           |
| Lost updates in storage                           | Writes are serialized per key.                                                                                                                                                                                                                       |

Accepted risks: "Reset with recovery phrase" replaces the wallet without the old password
(like MetaMask's forgot-password flow); plain-http sites may connect (with a warning); private
keys exist briefly as JavaScript strings while signing.

---

## 15. Testing

- `pnpm test` runs every `*.test.ts` under `packages/*/src` and `apps/*/src` with Vitest in
  Node (`vitest.config.ts`).
- What's covered:
  - **vault:** derivation against known addresses (the public Hardhat/Anvil test phrase),
    vault round-trip, wrong password, tampering, unsafe KDF parameters, concurrent
    `addAccount`.
  - **networks:** custom-network parsing, hidden-character cleaning, snapshots, copycat tokens.
  - **decoder:** token standards, approvals, routers, Universal Router steps, nested batches,
    collisions, typed data (permits, Permit2, chain checks, hidden characters, no chain),
    personal_sign and SIWE, the selector database format.
  - **extension:** provider behaviour, formatting, the storage serializer, approval queue
    limits, fee rules, and fee editing end to end (`fee-signing.test.ts`: both send paths against a
    fake RPC; the signed transaction is decoded and compared with what was shown).
- Live tests (`*.live.test.ts`) are skipped unless `LIVE=1`; they check every built-in RPC,
  default token and known contract against real chains and Sourcify, and read a recent
  token-moving transaction on Ethereum and Base for the activity details (`receipt.live`).
- Manual testing was done against a local chain (chain 1337 at `127.0.0.1:8545`): native sends,
  Max sends, deploying an OpenZeppelin ERC-20, transfers, approve/revoke, a reverting
  transfer, adding a token. Use only test wallets.

---

## 16. Tooling and conventions

- **TypeScript** (`tsconfig.base.json`): `strict`, `noUncheckedIndexedAccess`,
  `verbatimModuleSyntax`, `isolatedModules`, `noEmit`. Each package has its own `tsconfig.json`;
  `pnpm typecheck` runs them all.
- **ESLint** (`eslint.config.js`): recommended JS + TypeScript rules, React hooks rules,
  Node globals for scripts, `no-console` (warn/error allowed), and a rule that forbids
  `dangerouslySetInnerHTML`. `data/` and `dist/` are ignored.
- **Prettier** (`.prettierrc.json`): single quotes, semicolons, trailing commas, width 100.
- **No invisible characters in source.** Code-point ranges are written as numbers
  (`0x202e`), never as literal characters.
- **Amounts** are `bigint` in the background and decimal strings across messages.
- **Pages import narrow entry points.** The popup and approval window use the small subpaths,
  never a package root: `@anfinia/vault/ui` (phrase rules, password length),
  `@anfinia/networks/links` (explorer links) and `/tokens`, and
  `@anfinia/decoder/format`. A package root pulls in the keyring, the chain lists or the
  whole decoder. Importing it from a page roughly doubles that page's bundle (popup 345 KB
  instead of 556 KB). Types can come from anywhere with `import type`.
- **Git-ignored:** `node_modules/`, `dist/`, `coverage/`, `data/raw/`, the generated selector
  database.

---

## 17. Common tasks

**Add a built-in network.** Add it to `NETWORKS` in `packages/networks/src/chains.ts` (viem chain,
2+ CORS-enabled public RPCs, `opStack` if it's an OP-stack L2), then run the live test.

**Add a default token.** Add it to `DEFAULT_TOKENS` in `packages/networks/src/tokens.ts`; run
`$env:LIVE='1'; pnpm test networks.live` to verify symbol and decimals on-chain.

**Teach the decoder a contract.** Add the ABI to `abis.ts` (and `ABIS`), the address to
`contracts.ts`, and if it deserves a sentence, a case in `describeKnownFunction` or a dedicated
describer in `interpret.ts`. Add tests in `decoder.test.ts`.

**Add a UI ↔ background method.** Add it to the `Methods` map in `src/shared/messages.ts`, then a
handler in `src/background/index.ts` (the type checker insists), then call it with `run(...)`.

**Rebuild the selector database with more coverage.**

```powershell
pnpm data:selectors --min-count=5
```

---

## 18. Known limits and open items

- Before publishing: replace the EIP-6963 `rdns` placeholder (`WALLET_RDNS` in
  `src/inpage/provider.ts`) with a reversed domain you control, and re-check Sourcify's data
  terms (informal permission only, see 13.1).
- Not yet tested end to end in real Chrome with Remix and Sepolia.
- No hardware wallets, no Solana or other non-EVM chains, no swaps or price data.
- Replaced or dropped transactions, nonce conflicts and fee spikes aren't handled specially;
  a transaction stays "pending" until a receipt appears.
- AI-assisted decoding was discussed and deferred.
