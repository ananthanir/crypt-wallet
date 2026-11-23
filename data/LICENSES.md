# Bundled data: sources and licenses

Every dataset the wallet ships with, where it comes from, and the terms it is under.
Regenerate the data with the `pnpm data:*` scripts (see the README).

| Data | Output | Source | License | Status |
|---|---|---|---|---|
| Function selectors | `apps/extension/public/data/selectors.bin.gz` | [Sourcify](https://sourcify.dev) parquet export v2 (`signatures`, `compiled_contracts_signatures`) at export.sourcify.dev | **Not stated** for the data. The Sourcify code repository ([argotorg/sourcify](https://github.com/argotorg/sourcify)) is MIT, and the signature API's OpenAPI description is MIT, but neither covers the dataset itself. | ⚠️ **Open:** confirm terms with Sourcify before publishing the extension. Fine for local/personal use. |
| Chain names and currencies | `packages/networks/src/data/chains.json` | [ethereum-lists/chains](https://github.com/ethereum-lists/chains) via chainid.network/chains.json | MIT | OK |
| Token metadata (Ethereum, some Arbitrum) | `packages/networks/src/data/tokens.json` | [ethereum-lists/tokens](https://github.com/ethereum-lists/tokens) | MIT | OK |
| Default tokens and known contracts | `packages/networks/src/tokens.ts`, `packages/decoder/src/contracts.ts` | Hand-curated; addresses verified on-chain (and against Sourcify names) by the `*.live.test.ts` suites | Facts (addresses, symbols) | OK |

## Notes

- Function signatures are short facts (a function name and its argument types) derived from public,
  verified smart contracts. That likely limits any copyright claim, but this is not legal advice:
  get Sourcify's confirmation (or a lawyer's view) before distributing the extension publicly.
- The selector database contains only function signatures used by verified contracts
  on Sourcify at least `--min-count` times (default 10), ranked by how many verified contracts use them. Junk
  names deployed to collide with popular selectors are filtered out when a real name exists.
- Being in the token snapshot is not a mark of trust. The wallet uses it only for offline
  symbols and decimals of an address it is already showing; only the hand-curated default
  tokens are treated as well-known.
- No RPC URLs from ethereum-lists are bundled. Only built-in, individually checked RPCs and
  RPCs the user adds are used.
