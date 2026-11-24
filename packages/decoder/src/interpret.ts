/**
 * Turn a decoded transaction into one plain-language sentence plus risk warnings.
 * Needs a few lookups (token metadata, address labels, "is this a contract?") which the
 * caller provides, so this module stays free of network code.
 */
import { getAddress, isAddressEqual, type Address } from 'viem';
import { formatAmount, formatTimestamp, shortAddress } from './format';
import type { DecodedCall, DecodedStep, DecodeResult, Description, Warning } from './types';
import { CONTRACT_BALANCE, decodeV3Path, UR_ADDRESS_THIS, UR_MSG_SENDER } from './universal-router';
import { asAddress, asAddresses, asBigInt, asBool, asBytes, param } from './values';

export type TokenInfo =
  | {
      kind: 'erc20';
      symbol: string;
      decimals: number;
      /** Set when the token copies a well-known symbol but is not the verified token. */
      impersonates?: { symbol: string; real: Address | null };
    }
  | { kind: 'nft'; standard: 'erc721' | 'erc1155'; name: string };

export interface Resolver {
  token(address: Address): Promise<TokenInfo | null>;
  /** Human label: own accounts, known contracts, tokens. */
  label(address: Address): Promise<string | null>;
  /** null if unknown (e.g. RPC failed). */
  isContract(address: Address): Promise<boolean | null>;
  /** True for any account in this wallet (not just the signer). */
  isOwnAccount?(address: Address): boolean;
}

export interface TxContext {
  chainId: number;
  from: Address;
  /** Native value sent with the transaction, in wei. */
  value: bigint;
  native: { symbol: string; decimals: number };
}

/** At or above this, an allowance is effectively unlimited (2^128). */
export const UNLIMITED_THRESHOLD = 1n << 128n;

export class Describer {
  readonly warnings: Warning[] = [];
  constructor(
    readonly ctx: TxContext,
    readonly resolve: Resolver,
  ) {}

  warn(level: Warning['level'], message: string) {
    if (!this.warnings.some((w) => w.message === message)) this.warnings.push({ level, message });
  }

  isMe(a: Address) {
    return isAddressEqual(a, this.ctx.from);
  }

  /** The signer or any other account in this wallet. */
  isMine(a: Address) {
    return this.isMe(a) || this.resolve.isOwnAccount?.(a) === true;
  }

  async name(a: Address): Promise<string> {
    if (this.isMe(a)) return 'you';
    return (await this.resolve.label(a)) ?? shortAddress(getAddress(a));
  }

  nativeAmount(v: bigint) {
    return `${formatAmount(v, this.ctx.native.decimals)} ${this.ctx.native.symbol}`;
  }

  /** "1.5 USDC", "unlimited USDC", or "1500000 units of 0x1234â€¦" for unknown tokens. */
  async tokenAmount(
    token: Address,
    v: bigint,
    opts: { unlimitedOk?: boolean } = {},
  ): Promise<string> {
    const info = await this.resolve.token(token);
    if (info?.kind === 'erc20') {
      this.checkCopycat(token, info);
      if (opts.unlimitedOk && v >= UNLIMITED_THRESHOLD) return `unlimited ${info.symbol}`;
      return `${formatAmount(v, info.decimals)} ${info.symbol}`;
    }
    if (opts.unlimitedOk && v >= UNLIMITED_THRESHOLD)
      return `an unlimited amount of ${await this.name(token)}`;
    this.warn('warning', `Unknown token ${shortAddress(token)}: amounts are shown in raw units.`);
    return `${v.toString()} units of ${await this.name(token)}`;
  }

  async tokenSymbol(token: Address): Promise<string> {
    const info = await this.resolve.token(token);
    if (info?.kind !== 'erc20') return await this.name(token);
    this.checkCopycat(token, info);
    return info.symbol;
  }

  /** Warn when a token calls itself e.g. "USDC" but is not the verified USDC. */
  checkCopycat(token: Address, info: Extract<TokenInfo, { kind: 'erc20' }>) {
    const imp = info.impersonates;
    if (!imp) return;
    this.warn(
      'warning',
      imp.real
        ? `The token ${shortAddress(getAddress(token))} calls itself ${info.symbol}, but it is not the real ${imp.symbol} on this network (${shortAddress(imp.real)}). It may be a copycat.`
        : `The token ${shortAddress(getAddress(token))} calls itself ${info.symbol}. This wallet has no verified ${imp.symbol} on this network, so it cannot confirm this is the real one.`,
    );
  }

  /** Warn when a spender/operator is a plain account rather than a contract. */
  async checkSpender(spender: Address, what: string) {
    if (this.isMe(spender)) return;
    if (this.isMine(spender)) {
      this.warn('info', `The ${what} is another account in this wallet.`);
      return;
    }
    if ((await this.resolve.isContract(spender)) === false) {
      this.warn(
        'danger',
        `The ${what} ${shortAddress(spender)} is a regular account, not a contract. Approvals to personal accounts are a common way to steal funds.`,
      );
    }
  }

  /**
   * Warn when funds go to someone other than the user. `router` is the contract being called:
   * routers often send output to themselves first and forward it in a later step.
   */
  async checkRecipient(recipient: Address | null, what = 'output', router?: Address) {
    if (!recipient) return;
    if (this.isMine(recipient)) return;
    if (router && isAddressEqual(recipient, router)) return;
    if (isAddressEqual(recipient, UR_MSG_SENDER) || isAddressEqual(recipient, UR_ADDRESS_THIS))
      return;
    this.warn(
      'danger',
      `The ${what} goes to ${await this.name(recipient)}, not to you. Make sure that is intended.`,
    );
  }
}

export async function describeTransaction(
  result: DecodeResult,
  ctx: TxContext,
  resolve: Resolver,
  to: Address | null,
): Promise<Description> {
  const d = new Describer(ctx, resolve);
  let summary: string;

  switch (result.kind) {
    case 'native-transfer': {
      summary = `Send ${d.nativeAmount(ctx.value)} to ${await d.name(to!)}`;
      if ((await resolve.isContract(to!)) === true) {
        d.warn('info', 'The recipient is a contract, not a personal account.');
      }
      break;
    }
    case 'deploy':
      summary = `Deploy a new contract (${result.bytecodeSize.toLocaleString('en-US')} bytes)`;
      break;
    case 'unknown':
      summary = `Call an unknown function on ${await d.name(result.to)}`;
      d.warn(
        'warning',
        'This transaction could not be decoded. Only continue if you trust this site and know what it does.',
      );
      break;
    case 'call':
      summary = await describeCall(d, result.call);
      break;
  }

  if (ctx.value > 0n && result.kind !== 'native-transfer' && !summary.includes(ctx.native.symbol)) {
    summary += `, and send ${d.nativeAmount(ctx.value)}`;
  }
  return { summary, warnings: sortWarnings(d.warnings) };
}

function sortWarnings(w: Warning[]): Warning[] {
  const rank = { danger: 0, warning: 1, info: 2 } as const;
  return [...w].sort((a, b) => rank[a.level] - rank[b.level]);
}

export async function describeCall(d: Describer, call: DecodedCall): Promise<string> {
  if (call.confidence === 'guessed') {
    d.warn(
      'info',
      `Function name guessed from its 4-byte signature (${call.signature}). The contract could do something different.`,
    );
    if (call.alternatives.length > 0) {
      d.warn(
        'warning',
        `This signature is ambiguous; it also matches ${call.alternatives.join(', ')}.`,
      );
    }
  }
  const described = await describeKnownFunction(d, call);
  if (described) return described;
  const where = call.contractName ?? (await d.name(call.to));
  return `Call ${call.functionName} on ${where}`;
}

async function describeKnownFunction(d: Describer, call: DecodedCall): Promise<string | null> {
  const p = call.params;
  const token = call.to;

  switch (call.signature) {
    case 'transfer(address,uint256)': {
      const to = asAddress(param(p, 'to'))!;
      if (isAddressEqual(to, token)) {
        d.warn(
          'danger',
          'You are sending tokens to the token contract itself. They will very likely be lost.',
        );
      }
      return `Send ${await d.tokenAmount(token, asBigInt(param(p, 'amount'))!)} to ${await d.name(to)}`;
    }

    case 'approve(address,uint256)': {
      const spender = asAddress(param(p, 'spender'))!;
      const amount = asBigInt(param(p, 'amount'))!;
      const info = await d.resolve.token(token);
      if (info?.kind === 'nft') {
        await d.checkSpender(spender, 'approved address');
        return `Allow ${await d.name(spender)} to transfer ${info.name} #${amount}`;
      }
      if (amount === 0n)
        return `Remove ${await d.name(spender)}'s permission to spend your ${await d.tokenSymbol(token)}`;
      await d.checkSpender(spender, 'spender');
      if (amount >= UNLIMITED_THRESHOLD) {
        d.warn(
          'warning',
          `This gives ${await d.name(spender)} permission to spend all of your ${await d.tokenSymbol(token)}, now and in the future, until you revoke it.`,
        );
      }
      return `Allow ${await d.name(spender)} to spend ${await d.tokenAmount(token, amount, { unlimitedOk: true })}`;
    }

    case 'increaseAllowance(address,uint256)': {
      const spender = asAddress(param(p, 'spender'))!;
      await d.checkSpender(spender, 'spender');
      return `Allow ${await d.name(spender)} to spend ${await d.tokenAmount(token, asBigInt(param(p, 'addedValue'))!, { unlimitedOk: true })} more`;
    }

    case 'decreaseAllowance(address,uint256)': {
      const spender = asAddress(param(p, 'spender'))!;
      return `Reduce ${await d.name(spender)}'s allowance by ${await d.tokenAmount(token, asBigInt(param(p, 'subtractedValue'))!)}`;
    }

    case 'transferFrom(address,address,uint256)': {
      const from = asAddress(param(p, 'from'))!;
      const to = asAddress(param(p, 'to'))!;
      const n = asBigInt(param(p, 'amount'))!;
      const info = await d.resolve.token(token);
      const what = info?.kind === 'nft' ? `${info.name} #${n}` : await d.tokenAmount(token, n);
      return `Move ${what} from ${await d.name(from)} to ${await d.name(to)}`;
    }

    case 'safeTransferFrom(address,address,uint256)':
    case 'safeTransferFrom(address,address,uint256,bytes)': {
      const to = asAddress(param(p, 'to'))!;
      const id = asBigInt(param(p, 'tokenId'))!;
      const info = await d.resolve.token(token);
      return `Transfer ${info?.kind === 'nft' ? info.name : await d.name(token)} #${id} to ${await d.name(to)}`;
    }

    case 'safeTransferFrom(address,address,uint256,uint256,bytes)': {
      const to = asAddress(param(p, 'to'))!;
      const info = await d.resolve.token(token);
      const coll = info?.kind === 'nft' ? info.name : await d.name(token);
      return `Transfer ${asBigInt(param(p, 'amount'))} of ${coll} #${asBigInt(param(p, 'id'))} to ${await d.name(to)}`;
    }

    case 'safeBatchTransferFrom(address,address,uint256[],uint256[],bytes)': {
      const to = asAddress(param(p, 'to'))!;
      const ids = param(p, 'ids');
      const count = ids?.kind === 'array' ? ids.items.length : 0;
      const info = await d.resolve.token(token);
      return `Transfer ${count} kinds of ${info?.kind === 'nft' ? info.name : await d.name(token)} items to ${await d.name(to)}`;
    }

    case 'setApprovalForAll(address,bool)': {
      const operator = asAddress(param(p, 'operator'))!;
      const info = await d.resolve.token(token);
      const coll = info?.kind === 'nft' ? info.name : await d.name(token);
      if (!asBool(param(p, 'approved')))
        return `Remove ${await d.name(operator)}'s access to all your ${coll} items`;
      await d.checkSpender(operator, 'operator');
      d.warn(
        'danger',
        `${await d.name(operator)} will be able to transfer every ${coll} item you own, without asking again. Only do this on a marketplace you trust.`,
      );
      return `Give ${await d.name(operator)} control of all your ${coll} items`;
    }

    case 'deposit()':
      return call.contractName?.includes('WETH')
        ? `Wrap ${d.nativeAmount(d.ctx.value)} into W${d.ctx.native.symbol}`
        : null;

    case 'withdraw(uint256)': {
      if (!call.contractName?.includes('WETH')) return null;
      const wad = asBigInt(param(p, 'wad'))!;
      return `Unwrap ${formatAmount(wad, d.ctx.native.decimals)} W${d.ctx.native.symbol} into ${d.ctx.native.symbol}`;
    }

    case 'approve(address,address,uint160,uint48)': {
      // Permit2 allowance
      const tok = asAddress(param(p, 'token'))!;
      const spender = asAddress(param(p, 'spender'))!;
      const amount = asBigInt(param(p, 'amount'))!;
      const exp = asBigInt(param(p, 'expiration'))!;
      await d.checkSpender(spender, 'spender');
      return `Allow ${await d.name(spender)} to spend ${await d.tokenAmount(tok, amount, { unlimitedOk: true })} through Permit2 until ${formatTimestamp(exp)}`;
    }

    case 'multicall(bytes[])':
    case 'multicall(uint256,bytes[])':
    case 'multicall(bytes32,bytes[])':
    case 'aggregate3((address,bool,bytes)[])':
    case 'aggregate((address,bytes)[])':
      return describeBatch(d, call);

    case 'execute(bytes,bytes[],uint256)':
    case 'execute(bytes,bytes[])':
      return call.steps ? describeUniversalRouter(d, call.steps) : null;
  }

  if (call.contractName?.startsWith('Uniswap')) return describeUniswapRouter(d, call);
  return null;
}

async function describeBatch(d: Describer, call: DecodedCall): Promise<string> {
  const inner = call.inner ?? [];
  if (inner.length === 0)
    return `Run a batch of calls on ${call.contractName ?? (await d.name(call.to))}`;
  const parts: string[] = [];
  for (const c of inner) parts.push(await describeCall(d, c));
  // Uniswap multicalls are a swap plus housekeeping (refund/unwrap); show the swap first.
  if (parts.length === 1) return parts[0]!;
  return parts.map((s, i) => `${i + 1}) ${s}`).join('; ');
}

async function describeUniswapRouter(d: Describer, call: DecodedCall): Promise<string | null> {
  const p = call.params;
  const path = asAddresses(param(p, 'path'));
  const to = asAddress(param(p, 'to')) ?? asAddress(param(p, 'recipient'));
  const value = d.ctx.value;
  const sym = async (a: Address) => d.tokenSymbol(a);
  const amt = (a: Address, v: bigint) => d.tokenAmount(a, v);
  const name = call.functionName;

  // Uniswap v2-style: path of token addresses
  if (path && path.length >= 2) {
    const tin = path[0]!;
    const tout = path[path.length - 1]!;
    await d.checkRecipient(to, 'swap output', call.to);
    const ethIn = name.startsWith('swapExactETH') || name.startsWith('swapETH');
    const ethOut = name.endsWith('ForETH');
    const inStr = (v: bigint) => (ethIn ? d.nativeAmount(v) : amt(tin, v));
    const outStr = (v: bigint) => (ethOut ? d.nativeAmount(v) : amt(tout, v));
    const amountIn = asBigInt(param(p, 'amountIn'));
    const amountOut = asBigInt(param(p, 'amountOut'));
    const amountOutMin = asBigInt(param(p, 'amountOutMin'));
    const amountInMax = asBigInt(param(p, 'amountInMax'));
    if (name.startsWith('swapExact')) {
      return `Swap ${await inStr(amountIn ?? value)} for at least ${await outStr(amountOutMin ?? 0n)}`;
    }
    if (name.startsWith('swap')) {
      return `Swap at most ${await inStr(amountInMax ?? value)} for exactly ${await outStr(amountOut ?? 0n)}`;
    }
    if (name.startsWith('addLiquidity'))
      return `Add liquidity to ${await sym(tin)}/${await sym(tout)}`;
  }

  // Uniswap v3 single-hop
  if (name === 'exactInputSingle' || name === 'exactOutputSingle') {
    const tin = asAddress(param(p, 'tokenIn'))!;
    const tout = asAddress(param(p, 'tokenOut'))!;
    await d.checkRecipient(to, 'swap output', call.to);
    if (name === 'exactInputSingle') {
      return `Swap ${await amt(tin, asBigInt(param(p, 'amountIn'))!)} for at least ${await amt(tout, asBigInt(param(p, 'amountOutMinimum'))!)}`;
    }
    return `Swap at most ${await amt(tin, asBigInt(param(p, 'amountInMaximum'))!)} for exactly ${await amt(tout, asBigInt(param(p, 'amountOut'))!)}`;
  }

  // Uniswap v3 multi-hop (path bytes; reversed for exact output)
  if (name === 'exactInput' || name === 'exactOutput') {
    const decoded = decodeV3Path(asBytes(param(p, 'path')) ?? '0x');
    if (!decoded) return null;
    await d.checkRecipient(to, 'swap output', call.to);
    const { tokens } = decoded;
    if (name === 'exactInput') {
      return `Swap ${await amt(tokens[0]!, asBigInt(param(p, 'amountIn'))!)} for at least ${await amt(tokens.at(-1)!, asBigInt(param(p, 'amountOutMinimum'))!)}`;
    }
    return `Swap at most ${await amt(tokens.at(-1)!, asBigInt(param(p, 'amountInMaximum'))!)} for exactly ${await amt(tokens[0]!, asBigInt(param(p, 'amountOut'))!)}`;
  }

  if (name === 'unwrapWETH9') {
    await d.checkRecipient(asAddress(param(p, 'recipient')), 'unwrapped ETH', call.to);
    return `Unwrap to ${d.ctx.native.symbol}`;
  }
  if (name === 'refundETH') return `Refund unused ${d.ctx.native.symbol}`;
  if (name === 'sweepToken') {
    const tok = asAddress(param(p, 'token'))!;
    await d.checkRecipient(asAddress(param(p, 'recipient')), 'remaining tokens', call.to);
    return `Collect remaining ${await sym(tok)}`;
  }
  return null;
}

async function describeUniversalRouter(d: Describer, steps: DecodedStep[]): Promise<string> {
  const parts: string[] = [];
  const unwrapToNative = steps.some((s) => s.name === 'UNWRAP_WETH');
  for (const s of steps) {
    const p = s.params;
    if (!p) {
      parts.push(s.label);
      continue;
    }
    const recipient = asAddress(param(p, 'recipient'));
    switch (s.name) {
      case 'V3_SWAP_EXACT_IN':
      case 'V3_SWAP_EXACT_OUT':
      case 'V2_SWAP_EXACT_IN':
      case 'V2_SWAP_EXACT_OUT': {
        await d.checkRecipient(recipient, 'swap output');
        const tokens = s.name.startsWith('V3')
          ? decodeV3Path(asBytes(param(p, 'path')) ?? '0x')?.tokens
          : asAddresses(param(p, 'path'));
        if (!tokens || tokens.length < 2) {
          parts.push(s.label);
          break;
        }
        const exactIn = s.name.endsWith('EXACT_IN');
        // v3 exact-output paths are encoded output-first.
        const [tin, tout] =
          s.name === 'V3_SWAP_EXACT_OUT'
            ? [tokens.at(-1)!, tokens[0]!]
            : [tokens[0]!, tokens.at(-1)!];
        const outLabel = async (v: bigint) =>
          unwrapToNative && isWrappedNative(d, tout) ? d.nativeAmount(v) : d.tokenAmount(tout, v);
        const inLabel = async (v: bigint) =>
          v >= CONTRACT_BALANCE
            ? d.ctx.value > 0n
              ? d.nativeAmount(d.ctx.value)
              : `all ${await d.tokenSymbol(tin)} held by the router`
            : d.tokenAmount(tin, v);
        parts.push(
          exactIn
            ? `Swap ${await inLabel(asBigInt(param(p, 'amountIn'))!)} for at least ${await outLabel(asBigInt(param(p, 'amountOutMin'))!)}`
            : `Swap at most ${await inLabel(asBigInt(param(p, 'amountInMax'))!)} for exactly ${await outLabel(asBigInt(param(p, 'amountOut'))!)}`,
        );
        break;
      }
      case 'WRAP_ETH':
        break; // implied by the swap's ETH input
      case 'UNWRAP_WETH':
        await d.checkRecipient(recipient, `unwrapped ${d.ctx.native.symbol}`);
        break;
      case 'SWEEP': {
        await d.checkRecipient(recipient, 'remaining tokens');
        break;
      }
      case 'TRANSFER': {
        const tok = asAddress(param(p, 'token'))!;
        const v = asBigInt(param(p, 'value'))!;
        if (recipient && !d.isMe(recipient)) {
          parts.push(`Send ${await d.tokenAmount(tok, v)} to ${await d.name(recipient)}`);
        }
        break;
      }
      case 'PAY_PORTION': {
        const bips = asBigInt(param(p, 'bips'))!;
        parts.push(
          `Pay a ${Number(bips) / 100}% fee to ${recipient ? await d.name(recipient) : 'the app'}`,
        );
        break;
      }
      case 'PERMIT2_PERMIT': {
        const permit = p[0]?.value;
        const details =
          permit?.kind === 'tuple'
            ? permit.fields.find((f) => f.name === 'details')?.value
            : undefined;
        const spender =
          permit?.kind === 'tuple'
            ? asAddress(permit.fields.find((f) => f.name === 'spender')?.value)
            : null;
        if (details?.kind === 'tuple' && spender) {
          const tok = asAddress(details.fields.find((f) => f.name === 'token')?.value)!;
          const amount = asBigInt(details.fields.find((f) => f.name === 'amount')?.value)!;
          parts.push(
            `Use a Permit2 approval for ${await d.name(spender)} to spend ${await d.tokenAmount(tok, amount, { unlimitedOk: true })}`,
          );
        } else parts.push(s.label);
        break;
      }
      default:
        parts.push(s.label);
    }
  }
  if (parts.length === 0) return 'Run Uniswap router commands';
  return parts.length === 1 ? parts[0]! : parts.map((s, i) => `${i + 1}) ${s}`).join('; ');
}

const WRAPPED_NATIVE = new Set(
  [
    '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    '0x4200000000000000000000000000000000000006',
    '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
  ].map((a) => a.toLowerCase()),
);
function isWrappedNative(_d: Describer, a: Address) {
  return WRAPPED_NATIVE.has(a.toLowerCase());
}
