# Offline data: how it was obtained

The wallet decodes transactions without network lookups. It uses three datasets, all built by
the scripts in [`scripts/data/`](../scripts/data). Licenses and open questions are in
[LICENSES.md](LICENSES.md).

| Dataset            | Output                                          | Committed?      | Rebuild               |
| ------------------ | ----------------------------------------------- | --------------- | --------------------- |
| Function selectors | `apps/extension/public/data/selectors.bin.gz`   | No (~11 MB)     | `pnpm data:selectors` |
| Chains             | `packages/networks/src/data/chains.json`        | Yes             | `pnpm data:chains`    |
| Tokens             | `packages/networks/src/data/tokens.json`        | Yes             | `pnpm data:tokens`    |

`pnpm data:all` runs all three.

Options for `pnpm data:selectors`:

- `--min-count=N`: keep functions used by at least N verified contracts (default 10; see the
  sizes below).
- `--max-per-selector=N`: most names kept per function ID (default 3).
- `--refresh`: rebuild the usage cache in `raw/`.
- `--limit=N`: a trial run on the first N files.

## What is in this folder

| Path                | Kept in git | What it is                                                                                      |
| ------------------- | ----------- | ----------------------------------------------------------------------------------------------- |
| `README.md`         | Yes         | This file.                                                                                      |
| `LICENSES.md`       | Yes         | Source and license of every dataset.                                                            |
| `raw/usage.bin`     | No (192 MB) | Cache of selector usage counts (phase A below). Saves ~2.4 GB of downloads on the next rebuild. |
| `raw/tokens.tar.gz` | No (0.4 MB) | The ethereum-lists/tokens archive that `tokens.json` was built from.                            |

`raw/` is git-ignored. It can be deleted at any time: the scripts download what they need
again. Delete `raw/usage.bin` (or pass `--refresh`) to pick up newly verified contracts.

## Function selectors (Sourcify)

Source: the [Sourcify](https://sourcify.dev) parquet export v2 at `https://export.sourcify.dev`.
The script lists the bucket and reads the files with range requests, fetching only the columns
it needs. Nothing is stored except the cache below.

1. **Phase A, usage counts.** Read the hash and type columns of every file under
   `v2/compiled_contracts_signatures/` (~2.4 GB transferred). For each function signature, count
   how many verified compilations use it. Saved to `raw/usage.bin` (a hash table keyed by the
   first 8 bytes of the signature's keccak hash). Takes ~10 minutes; skipped when the cache exists.
2. **Phase B, signature texts.** Read the text column of every file under `v2/signatures/`
   (~130 MB, ~10M signatures). Hash each text with keccak-256 to get its selector (the first 4
   bytes) and look it up in the phase A counts. Keep a signature only when it:
   - parses as a well-formed function signature with valid Solidity ABI types,
   - is a function used by verified contracts (events, errors and unused texts are dropped), and
   - is used by at least 10 verified contracts (`--min-count`).
3. **Rank and write.** Per selector, keep up to 3 candidates (`--max-per-selector`). Real names
   rank above junk-looking ones (spam contracts deployed to collide with popular selectors), then
   more verified uses, then shorter. Written as gzip of format `AWSEL001` (see
   `packages/decoder/src/selector-db.ts`), plus `selectors.meta.json` with counts and the build
   time.

Current build (2026-11-23): 10,000,000 signature texts read; 724,133 selectors and 724,208
signatures kept; 25 MB raw, 10.9 MB gzipped. Lowering `--min-count` gives more coverage and a
larger file: 5 gives 1.3M selectors (21 MB), 2 gives 2.7M (43 MB), 1 gives 4.5M (73 MB).

At runtime the decoder still re-encodes every match and checks it against the calldata, so a
wrong candidate in this file can't produce a wrong decoding; at worst it gives no decoding.

## Chains (ethereum-lists/chains)

Source: `https://chainid.network/chains.json`, published from
[ethereum-lists/chains](https://github.com/ethereum-lists/chains) (MIT).

Kept per chain: chain ID, name, short name, native currency, first block explorer, and whether
it is a testnet (judged from the name only). RPC URLs are deliberately dropped: the wallet uses
only its own checked RPCs and ones the user adds. Text is stripped of control, zero-width and
bidi characters.

## Tokens (ethereum-lists/tokens)

Source: the `master` branch archive of
[ethereum-lists/tokens](https://github.com/ethereum-lists/tokens) (MIT), downloaded from
`codeload.github.com` to `raw/tokens.tar.gz` and unpacked with `tar`.

Kept for Ethereum (`eth`) and Arbitrum (`arb`): address (EIP-55 checksummed), symbol, decimals
and name. Entries with a bad address, decimals outside 0–36 or no symbol are skipped. Text is
cleaned the same way as chains.

Being listed is not a mark of trust. The wallet uses this file only for the symbol and decimals
of an address it is already showing. Only the hand-checked default tokens in
`packages/networks/src/tokens.ts` appear in balances or count as well-known.

## Hand-curated data

Default tokens (`packages/networks/src/tokens.ts`) and known contracts
(`packages/decoder/src/contracts.ts`) are written by hand. The opt-in live tests check them
on-chain:

```powershell
$env:LIVE='1'; pnpm test networks.live contracts.live
```
