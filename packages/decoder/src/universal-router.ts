/**
 * Uniswap Universal Router `execute(commands, inputs)`: each byte of `commands` is one step,
 * with its arguments ABI-encoded in the matching `inputs` entry.
 * Command ids 0x00–0x0e are the same across router versions; later ids differ by version,
 * so they are shown by number only.
 */
import {
  decodeAbiParameters,
  getAddress,
  parseAbiParameters,
  size,
  slice,
  type Address,
  type Hex,
} from 'viem';
import type { DecodedStep } from './types';
import { toDecodedParams } from './values';

const COMMAND_MASK = 0x3f;
const ALLOW_REVERT = 0x80;

const COMMANDS: Record<number, { name: string; label: string; params?: string }> = {
  0x00: {
    name: 'V3_SWAP_EXACT_IN',
    label: 'Swap (Uniswap v3, exact input)',
    params:
      'address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool payerIsUser',
  },
  0x01: {
    name: 'V3_SWAP_EXACT_OUT',
    label: 'Swap (Uniswap v3, exact output)',
    params:
      'address recipient, uint256 amountOut, uint256 amountInMax, bytes path, bool payerIsUser',
  },
  0x02: {
    name: 'PERMIT2_TRANSFER_FROM',
    label: 'Transfer tokens via Permit2',
    params: 'address token, address recipient, uint160 amount',
  },
  0x03: { name: 'PERMIT2_PERMIT_BATCH', label: 'Permit2 batch approval' },
  0x04: {
    name: 'SWEEP',
    label: 'Send remaining tokens',
    params: 'address token, address recipient, uint256 amountMin',
  },
  0x05: {
    name: 'TRANSFER',
    label: 'Transfer tokens',
    params: 'address token, address recipient, uint256 value',
  },
  0x06: {
    name: 'PAY_PORTION',
    label: 'Pay a fee portion',
    params: 'address token, address recipient, uint256 bips',
  },
  0x08: {
    name: 'V2_SWAP_EXACT_IN',
    label: 'Swap (Uniswap v2, exact input)',
    params:
      'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser',
  },
  0x09: {
    name: 'V2_SWAP_EXACT_OUT',
    label: 'Swap (Uniswap v2, exact output)',
    params:
      'address recipient, uint256 amountOut, uint256 amountInMax, address[] path, bool payerIsUser',
  },
  0x0a: {
    name: 'PERMIT2_PERMIT',
    label: 'Permit2 approval',
    params:
      '((address token, uint160 amount, uint48 expiration, uint48 nonce) details, address spender, uint256 sigDeadline) permitSingle, bytes signature',
  },
  0x0b: { name: 'WRAP_ETH', label: 'Wrap ETH', params: 'address recipient, uint256 amountMin' },
  0x0c: {
    name: 'UNWRAP_WETH',
    label: 'Unwrap WETH',
    params: 'address recipient, uint256 amountMin',
  },
  0x0d: { name: 'PERMIT2_TRANSFER_FROM_BATCH', label: 'Batch transfer via Permit2' },
  0x0e: { name: 'BALANCE_CHECK_ERC20', label: 'Check token balance' },
};

/** Router-internal recipient constants. */
export const UR_MSG_SENDER: Address = '0x0000000000000000000000000000000000000001';
export const UR_ADDRESS_THIS: Address = '0x0000000000000000000000000000000000000002';
/** amountIn sentinel meaning "use the router's whole balance" (1 << 255). */
export const CONTRACT_BALANCE = 1n << 255n;

export function decodeUniversalRouterSteps(
  commands: Hex,
  inputs: readonly Hex[],
): DecodedStep[] | null {
  const n = size(commands);
  if (n !== inputs.length) return null;
  const steps: DecodedStep[] = [];
  for (let i = 0; i < n; i++) {
    const byte = parseInt(slice(commands, i, i + 1), 16);
    const id = byte & COMMAND_MASK;
    const def = COMMANDS[id];
    let params = null;
    if (def?.params) {
      try {
        const abi = parseAbiParameters(def.params);
        params = toDecodedParams(abi, decodeAbiParameters(abi, inputs[i]!));
      } catch {
        params = null;
      }
    }
    steps.push({
      name: def?.name ?? `COMMAND_0x${id.toString(16).padStart(2, '0')}`,
      label: def?.label ?? `Router command 0x${id.toString(16).padStart(2, '0')}`,
      params,
      allowRevert: (byte & ALLOW_REVERT) !== 0,
    });
  }
  return steps;
}

/** Uniswap v3 path: token (20 bytes) | fee (3 bytes) | token | fee | token ... */
export function decodeV3Path(path: Hex): { tokens: Address[]; fees: number[] } | null {
  const len = size(path);
  if (len < 43 || (len - 20) % 23 !== 0) return null;
  const tokens: Address[] = [];
  const fees: number[] = [];
  tokens.push(getAddress(slice(path, 0, 20)));
  for (let offset = 20; offset < len; offset += 23) {
    fees.push(parseInt(slice(path, offset, offset + 3), 16));
    tokens.push(getAddress(slice(path, offset + 3, offset + 23)));
  }
  return { tokens, fees };
}
