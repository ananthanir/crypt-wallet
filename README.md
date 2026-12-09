# Anfinia

A calm Ethereum wallet for Chrome that explains every transaction in plain language.

Instead of raw hex, Anfinia shows what a transaction does, such as "Allow Uniswap V2 Router to
spend unlimited USDC", and warns you about risky requests. Decoding works offline.

> **Early software (v0.2.0).** Use testnets or small amounts.

## Features

- **Accounts:** create a wallet (12 or 24 word recovery phrase) or import one. Several accounts,
  with the same addresses as MetaMask.
- **Security:** password-encrypted vault (scrypt and AES-256-GCM) that locks itself after a set
  time.
- **Send and receive** ETH and ERC-20 tokens, with balances and activity.
- **Networks:** Ethereum, Base, Arbitrum One, OP Mainnet, Polygon, Sepolia and Base Sepolia,
  through free public RPCs. Use your own RPC or add any network.
- **Dapps:** connects through EIP-1193 (`window.ethereum`) and EIP-6963. You choose which
  accounts each site can see.
- **Plain-language signing:** transactions, messages (including Sign-In with Ethereum) and
  EIP-712 typed data are decoded and explained before you confirm.
- **Warnings** for unlimited approvals, approvals to personal accounts, copycat tokens,
  phishing sign-ins, hidden characters, signatures for the wrong network and more.
- **Offline decoding** with a built-in database of about 724,000 functions. An optional online
  lookup (off by default) sends only the 4-byte function ID.
- **Light, dark or system theme.** Use it as a toolbar popup or in a full tab.

## Run it locally

You need [Node](https://nodejs.org) 20 or later, [pnpm](https://pnpm.io) 11
(`npm install -g pnpm`) and Chrome 116 or later.

```powershell
pnpm install
```

```powershell
pnpm data:selectors
```

```powershell
pnpm build
```

`pnpm data:selectors` builds the function database. It takes about 10 minutes the first time
and downloads about 2.6 GB. You can skip it to try the app; the wallet then recognises far fewer
functions.

Then in Chrome:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose `apps/extension/dist`.
3. After each rebuild, click the reload icon on the extension card, then refresh any open dapp
   tabs.

`pnpm dev` rebuilds on every change.

**Try it with a dapp:** open <https://remix.ethereum.org>, choose **Injected Provider** under
"Environment", and pick Anfinia. For a local node such as Anvil, add it under Settings →
Networks and RPCs (`http://127.0.0.1:8545` is allowed; other `http://` addresses are not).

## Commands

| Command          | What it does                                   |
| ---------------- | ---------------------------------------------- |
| `pnpm build`     | Build the extension into `apps/extension/dist` |
| `pnpm dev`       | Rebuild on every change                        |
| `pnpm test`      | Run the tests                                  |
| `pnpm typecheck` | TypeScript checks                              |
| `pnpm lint`      | ESLint                                         |
| `pnpm format`    | Format with Prettier                           |
| `pnpm data:all`  | Rebuild the chain, token and function data     |
| `pnpm release`   | Check, build and zip for the Chrome Web Store  |

## Project layout

```
apps/extension/     the Chrome extension (Vite, React, Tailwind)
packages/vault/     keys, encryption and the keyring
packages/networks/  networks, RPCs and tokens
packages/decoder/   turns transactions and signatures into plain language
scripts/            build, release and data scripts
data/               how the bundled data was made, and its licences
```

## More

- [Dev.md](Dev.md): how everything works, part by part.
- [RELEASING.md](RELEASING.md): building and publishing a release.
- [data/README.md](data/README.md) and [data/LICENSES.md](data/LICENSES.md): the bundled data,
  its sources and licences. Function data comes from [Sourcify](https://sourcify.dev).
- [PRIVACY.md](PRIVACY.md): what the wallet stores and sends.
- [plan.md](plan.md): the original plan.
