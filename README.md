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

`dev:ui` serves `apps/extension/dev.html`, which stands in for the `chrome.*` APIs so the real background code and popup can be clicked through without reloading the extension. Its storage resets on every page reload. It is not part of the extension build.

Load in Chrome: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and choose `apps/extension/dist`. After a rebuild, click the reload icon on the extension card.

Use only test wallets and testnets during development.
