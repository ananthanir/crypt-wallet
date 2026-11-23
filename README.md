# ananth-wallet

A calm, MetaMask-style EVM wallet for Chrome (Manifest V3) that shows transactions in plain language. See [plan.md](plan.md) for the full plan.

## Layout

```
apps/extension/    Chrome extension (Vite + React + Tailwind)
packages/vault/    BIP-39 / BIP-44 keys, scrypt + AES-256-GCM encrypted vault, in-memory keyring
```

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
