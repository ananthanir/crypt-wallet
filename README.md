# ananth-wallet

A calm, MetaMask-style EVM wallet for Chrome (Manifest V3) that shows transactions in plain language. See [plan.md](plan.md) for the full plan.

## Layout

```
apps/extension/    Chrome extension (Vite + React + Tailwind)
packages/vault/    BIP-39 / BIP-44 keys, scrypt + AES-256-GCM encrypted vault, in-memory keyring
packages/networks/ built-in networks, RPCs, default tokens, chain and token snapshots
packages/decoder/  offline calldata / typed-data / message decoding and risk warnings
scripts/data/      builds the offline datasets
```

## Offline data

The wallet decodes transactions without network lookups. Its datasets are built by scripts
that download public sources. Sources and licenses are in [data/LICENSES.md](data/LICENSES.md).

| Command               | Output                                                              | Time                            |
| --------------------- | ------------------------------------------------------------------- | ------------------------------- |
| `pnpm data:chains`    | `packages/networks/src/data/chains.json` (committed)                | seconds                         |
| `pnpm data:tokens`    | `packages/networks/src/data/tokens.json` (committed)                | seconds                         |
| `pnpm data:selectors` | `apps/extension/public/data/selectors.bin.gz` (git-ignored, ~11 MB) | ~10 min first run, ~1 min after |

`data:selectors` reads about 2.6 GB of Sourcify's parquet export with range requests (only the
columns it needs) and caches the usage counts in `data/raw/` (git-ignored), so later runs only
redo the fast second phase. Options:

- `--min-count=N`: keep functions used by at least N verified contracts. The default is 10, which gives 724k selectors, 11 MB gzipped and about 25 MB in memory. 5 gives 1.3M selectors and 21 MB; 2 gives 2.7M and 43 MB.
- `--max-per-selector=N`: the default is 3.
- `--refresh`: rebuild the usage cache.
- `--limit=N`: a trial run on the first N files.

The file is not committed. On a fresh clone, run `pnpm data:selectors` before `pnpm build`.
Without it the build warns, and the wallet decodes only its small built-in signature set.

## Develop

Requires Node 20+ and pnpm.

```sh
pnpm install
pnpm test          # unit tests
pnpm typecheck
pnpm lint
pnpm build         # outputs apps/extension/dist
pnpm dev           # rebuilds dist on change
pnpm --filter @ananth-wallet/extension dev:ui   # popup + background in a normal tab (in-memory storage)
$env:LIVE='1'; pnpm test networks.live          # check every built-in RPC and token on-chain
```

`dev:ui` serves two dev-only pages, neither part of the extension build. Both stand in for the `chrome.*` APIs in memory, so storage resets on every page reload.

- `/dev.html`: the popup and background together, to click through the wallet UI.
- `/dapp.html`: a test dapp wired through the real inpage provider, content bridge, background and approval window. Use it to try connect, network switch, decoded transactions, message and typed-data signing, events and errors. Add `?setup=1` (`/dapp.html?setup=1`) to import the public Anvil test wallet and connect automatically.

To try a real dapp, load the built extension in Chrome and open e.g. https://remix.ethereum.org. Under "Environment", pick the injected provider and choose ananth-wallet.

More live checks (opt-in, hit real RPCs and Sourcify):

```powershell
$env:LIVE='1'; pnpm test contracts.live
```

Load in Chrome: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and choose `apps/extension/dist`. After a rebuild, click the reload icon on the extension card.

Use only test wallets and testnets during development.
