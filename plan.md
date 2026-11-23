# ananth-wallet — Project Plan

A MetaMask-style EVM browser extension (Chrome, Manifest V3) with two goals that differ from the usual wallet:

1. **Minimal, calm UI**: little to no animation.
2. **Human-readable calldata**: transactions are decoded to plain language (offline-first), not shown as raw hex.

## Decisions (agreed)

| Topic    | Decision                                                                       |
| -------- | ------------------------------------------------------------------------------ |
| Name     | `ananth-wallet`                                                                |
| Platform | Chrome extension, Manifest V3 (Firefox later)                                  |
| Chains   | EVM only. Mainnet by default; known networks and testnets available via config |
| Stack    | TypeScript, React, viem, Vite, Tailwind                                        |
| Keys     | BIP-39 seed phrase, BIP-32/44 derivation, password-encrypted vault             |
| Decoding | Offline-first; optional online fallback, off by default                        |
| RPC      | Free public RPCs by default, plus user-added custom RPCs                       |

## v1 scope

- Create / import wallet (seed phrase)
- Lock / unlock, auto-lock
- Send / receive native currency and ERC-20
- Token balances
- dapp connection via EIP-1193 + EIP-6963
- Transaction and message signing with decoded calldata
- Network management (known list, custom RPC, testnets)

Out of scope for v1: hardware wallets, swaps, NFTs UI, non-EVM chains, mobile, Firefox.

---

## 1. Architecture

```
ananth-wallet/
  apps/extension/
    manifest.json
    src/
      background/   service worker: vault, signing, RPC, approval queue, permissions
      content/      bridge between page and background
      inpage/       injected EIP-1193 provider + EIP-6963 announcement
      popup/        React UI (accounts, balances, send, receive, settings)
      approval/     React UI for connect / sign / tx confirmation
  packages/
    vault/          BIP-39, BIP-32/44, encrypted keystore
    decoder/        calldata decoding pipeline + bundled data
    networks/       chain config, RPC health checks
    ui/             shared components, design tokens
  data/             generated bundles (selectors, known contracts, tokens, chains)
  scripts/          data build scripts
  plan.md
```

### Trust boundaries

- **Service worker** is the only place keys exist in memory. It holds the decrypted key only while unlocked.
- **Popup and approval pages** never see the seed or private keys. They send requests to the background and render results.
- **Inpage script** (runs in the web page) is untrusted. All it can do is send requests; the background validates every one.
- Permissions are per origin.

### Message flow

`dapp → window.ethereum.request()` → inpage → `postMessage` → content script → `chrome.runtime` → background → (approval popup if needed) → response back along the same path.

Read-only methods (`eth_call`, `eth_getBalance`, `eth_blockNumber`...) are proxied to the active RPC. Sensitive methods (`eth_requestAccounts`, `eth_sendTransaction`, `personal_sign`, `eth_signTypedData_v4`, `wallet_switchEthereumChain`, `wallet_addEthereumChain`) require user approval.

---

## 2. Vault and key management

- Mnemonic generation and import: BIP-39 (12 words default, allow 24). Validate checksum on import.
- Derivation: BIP-44 path `m/44'/60'/0'/0/n`. Multiple accounts from one seed.
- Encryption: AES-256-GCM (WebCrypto). Key derived from the password with scrypt or Argon2id (tuned for ~0.5–1 s on a typical laptop). Random salt and IV per vault.
- Stored in `chrome.storage.local` as ciphertext only.
- Unlocked state in memory in the service worker (and `chrome.storage.session` only if needed to survive worker restarts, never the plaintext seed in `local`).
- Auto-lock after configurable idle time; lock on browser close.
- Seed phrase reveal requires password re-entry.
- Wipe sensitive buffers after use where possible.
- Import of a raw private key as an extra (optional) account type.

---

## 3. dapp connection

- **EIP-1193** provider: `request`, `on`, `removeListener`; events `accountsChanged`, `chainChanged`, `connect`, `disconnect`.
- **EIP-6963** discovery: respond to `eip6963:requestProvider` with an `eip6963:announceProvider` event (name `ananth-wallet`, icon, rdns). This is how Remix and other modern dapps find the wallet.
- Also set `window.ethereum` for older dapps, without clobbering another wallet already present.
- Supported methods v1: `eth_requestAccounts`, `eth_accounts`, `eth_chainId`, `net_version`, `eth_sendTransaction`, `personal_sign`, `eth_signTypedData_v4`, `wallet_switchEthereumChain`, `wallet_addEthereumChain`, plus read-only proxies.
- Per-origin permissions with a connected-sites list and revoke.
- Request queue so multiple dapp requests don't overlap approval windows.

---

## 4. Calldata decoder

### Pipeline (first match wins, each result carries a confidence level)

1. **Known contract + ABI (bundled)**: ERC-20, ERC-721, ERC-1155, WETH, Permit2, major routers. Full named arguments. Confidence: _high_.
2. **Known contract address, selector lookup**: address is labeled; selector matched in that contract's known ABI.
3. **Selector database (bundled, offline)**: 4-byte selector → candidate signatures. Arguments decoded from the signature. Confidence: _medium_, or _low_ if there are multiple candidates.
4. **Optional online lookup (off by default)**: Sourcify for verified ABIs.
5. **EIP-712 typed data**: already structured; render fields with labels.
6. **Unknown**: "Unknown contract call" warning, raw hex available behind an expander.

### Candidate disambiguation (no AI needed)

When a selector has several candidate signatures:

- Try decoding the calldata with each. Discard candidates that fail ABI validation (wrong length, bad padding, offsets out of range, invalid address/bool encoding).
- Rank the survivors by verified-contract frequency and known-standard priority.
- Show the best match and flag "multiple possible matches" if more than one survives.

### Presentation

- Plain-language summary: "Approve Uniswap V3 Router to spend unlimited USDC".
- Amounts formatted with token decimals; addresses resolved to labels / ENS (ENS only via the user's RPC).
- Warnings: unlimited approvals, `setApprovalForAll`, unverified/unknown contracts, sending to a contract address that is a token contract, signing over permit/Permit2.
- Raw data always available behind an "advanced" expander.

### Later (post-v1)

- Transaction simulation (balance changes) via a node with trace support or an optional third-party API.

---

## 5. Offline data

### Sources

| Data                | Source                                                                                                                             | Notes                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Function signatures | Sourcify signature database (includes the former openchain.xyz data, 4byte.directory data, and signatures from verified contracts) | Parquet export at export.sourcify.dev; inspect bucket layout before scripting |
| Chains              | ethereum-lists/chains (`chains.json`, MIT)                                                                                         | Trust chain ID and currency; verify RPCs ourselves                            |
| Tokens              | Curated token list(s)                                                                                                              | Check URLs and licenses when building                                         |
| Known contracts     | Hand-curated JSON                                                                                                                  | Routers, WETH, Permit2, Seaport, top tokens                                   |

### Build scripts (`scripts/`)

- `build-selectors`: download the signature export, filter, rank, write a compact binary file (sorted 4-byte keys + string table, compressed).
- `build-chains`: snapshot `chains.json` into a trimmed bundle.
- `build-tokens`: produce the token bundle.
- Output goes in `data/` and is bundled into the extension. Scripts are re-runnable to refresh.

### Selector DB strategy

- Keep **all** signatures that appear in verified contracts (filters most junk); drop the unverified/brute-forced long tail unless size allows.
- Store collisions with ranking metadata.
- Measure real size once downloaded and decide the cut. Target: tens of MB at most.
- Lookup is binary search over the sorted key table; load lazily in the background, not on every popup open.

### Licenses

Check license terms of every dataset before bundling or publishing the extension. Record them in `data/LICENSES.md`.

---

## 6. Networks and RPC

- Default: Ethereum mainnet. Bundled snapshot of known chains (incl. Sepolia and major L2s) available to enable.
- Defaults are a few hand-picked free public RPCs per chain, with failover. Users can add custom RPCs.
- On adding any RPC, call `eth_chainId` and reject mismatches.
- Show a warning for custom networks, and note that public RPCs can see the user's IP and addresses.
- Gas: EIP-1559 fee estimation with slow/normal/fast, editable in advanced view.

---

## 7. UI and design principles

- **Motion**: near zero. Only short (≤150 ms) fades for state changes and a simple spinner/skeleton for loading. No slides, bounces, pulses or long easings.
- Respect `prefers-reduced-motion`; add an "Animations: off" setting (default minimal).
- Information-dense, calm layout. Light and dark theme.
- Popup: account selector, network selector, balances, Send, Receive, activity, settings.
- Approval window: clear origin, network, account, decoded summary, risk warnings, advanced raw view, Reject / Confirm.
- Accessibility: keyboard navigable, sufficient contrast, labelled controls.

---

## 8. Build order

| Step | Deliverable                                                                                                                                     |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Scaffold repo (Vite + MV3 + React + Tailwind + TS), lint/format, test setup. Vault package: create / import / encrypt / unlock, with unit tests |
| 2    | Popup UI: onboarding, unlock, account, network switcher, native + ERC-20 balances, send/receive. Minimal-motion design tokens from the start    |
| 3    | Provider injection: inpage EIP-1193, EIP-6963, content bridge, background router, connect flow, permissions                                     |
| 4    | Decoder package + approval screens for tx/sign/typed data, with a bundled starter dataset (ERC standards + known contracts)                     |
| 5    | Data build scripts: full selector DB, chains, tokens; license check; size measurement                                                           |
| 6    | Hardening and polish: auto-lock, error states, custom RPC/networks, settings, optional online lookup toggle                                     |
| 7    | Testing: unit tests (vault, decoder), manual dapp testing against Remix and a local Hardhat/Anvil node and Sepolia, security review             |

---

## 9. Testing

- Unit: vault encryption round-trip, BIP-39/44 vectors, decoder against known calldata fixtures, collision disambiguation.
- Integration: extension loaded in Chrome against Anvil/Hardhat; connect from Remix; send tx; sign typed data.
- Use testnets and local nodes only. No real funds during development.

## 10. Security checklist

- Keys and seed never leave the service worker; never logged.
- Strict CSP; no remote code; minimal `permissions` in manifest.
- Validate every message by sender and origin; sanitize all dapp-supplied strings before rendering (no `dangerouslySetInnerHTML`).
- Phishing-resistant display: show the full origin, and full address with checksum.
- Clear warnings for unlimited approvals and blind signing.
- Dependency pinning and audit; prefer well-reviewed libraries (viem, @scure/bip39, @scure/bip32, @noble/*).
- Independent review before anyone uses it with real funds.

## 11. Open items

- Exact layout of Sourcify's signature export (inspect before writing `build-selectors`).
- Dataset license terms.
- Token list source and URLs.
- Final default RPC list per chain.
- Wallet icon/branding for the EIP-6963 announcement.
