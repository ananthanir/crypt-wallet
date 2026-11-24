/**
 * Calldata decoding pipeline, offline. First match wins:
 *   1. known contract with a bundled ABI → verified
 *   2. token standard ABIs (ERC-20/721/1155) → standard
 *   3. selector index → guessed (strict round-trip check; collisions reported)
 * Decoding never trusts a match unless re-encoding the arguments reproduces the calldata.
 */
import {
  decodeAbiParameters,
  encodeAbiParameters,
  getAddress,
  parseAbiItem,
  size,
  slice,
  toFunctionSelector,
  toFunctionSignature,
  type Abi,
  type AbiFunction,
  type Address,
  type Hex,
} from 'viem';
import { ABIS, ERC1155_ABI, ERC20_ABI, ERC721_ABI } from './abis';
import { findKnownContract } from './contracts';
import { lookupSelector } from './signatures';
import type { DecodedCall, DecodeResult } from './types';
import { decodeUniversalRouterSteps } from './universal-router';
import { asBytes, param, toDecodedParams } from './values';

const MAX_DEPTH = 3;

const selectorCache = new WeakMap<Abi, Map<Hex, AbiFunction>>();
function functionsBySelector(abi: Abi): Map<Hex, AbiFunction> {
  let m = selectorCache.get(abi);
  if (!m) {
    m = new Map();
    for (const item of abi) if (item.type === 'function') m.set(toFunctionSelector(item), item);
    selectorCache.set(abi, m);
  }
  return m;
}

interface Match {
  item: AbiFunction;
  values: readonly unknown[];
  /** Bytes after the ABI-encoded arguments (some apps append tracking data). */
  trailing: number;
}

/**
 * Decode `data` against one function. `allowTrailing` tolerates extra bytes after the
 * arguments (accepted only for known/standard ABIs, never for guesses).
 */
function tryDecode(item: AbiFunction, data: Hex, allowTrailing: boolean): Match | null {
  const body = slice(data, 4);
  try {
    const values = decodeAbiParameters(item.inputs, body);
    const reencoded = encodeAbiParameters(item.inputs, values as unknown[]);
    const exact = reencoded.toLowerCase() === body.toLowerCase();
    if (exact) return { item, values, trailing: 0 };
    if (allowTrailing && body.toLowerCase().startsWith(reencoded.toLowerCase())) {
      return { item, values, trailing: size(body) - size(reencoded) };
    }
    return null;
  } catch {
    return null;
  }
}

function matchAbi(abi: Abi, selector: Hex, data: Hex): Match | null {
  const item = functionsBySelector(abi).get(selector);
  return item ? tryDecode(item, data, true) : null;
}

function build(
  to: Address,
  selector: Hex,
  m: Match,
  confidence: DecodedCall['confidence'],
  contractName: string | null,
  alternatives: string[] = [],
): DecodedCall {
  return {
    to,
    selector,
    functionName: m.item.name,
    signature: toFunctionSignature(m.item),
    params: toDecodedParams(m.item.inputs, m.values),
    confidence,
    contractName,
    alternatives,
  };
}

export function decodeCall(chainId: number, to: string, data: Hex, depth = 0): DecodedCall | null {
  if (size(data) < 4) return null;
  const target = getAddress(to);
  const selector = slice(data, 0, 4).toLowerCase() as Hex;
  const known = findKnownContract(chainId, target);

  let call: DecodedCall | null = null;

  // 1. Known contract with bundled ABI.
  if (known?.abi) {
    const m = matchAbi(ABIS[known.abi], selector, data);
    if (m) call = build(target, selector, m, 'verified', known.name);
  }

  // 2. Token standards, valid on any contract.
  if (!call) {
    for (const abi of [ERC20_ABI, ERC721_ABI, ERC1155_ABI]) {
      const m = matchAbi(abi, selector, data);
      if (m) {
        call = build(target, selector, m, 'standard', known?.name ?? null);
        break;
      }
    }
  }

  // 3. Selector index: every candidate must round-trip exactly.
  if (!call) {
    const matches = lookupSelector(selector)
      .map((e) => tryDecode(e.item, data, false))
      .filter((m): m is Match => m !== null);
    if (matches.length > 0) {
      const [best, ...rest] = matches;
      call = build(
        target,
        selector,
        best!,
        'guessed',
        known?.name ?? null,
        rest.map((r) => toFunctionSignature(r.item)),
      );
    }
  }

  if (call && depth < MAX_DEPTH) expandNested(chainId, call, depth);
  return call;
}

/**
 * Try signatures from an outside source (e.g. an online lookup) against the calldata.
 * Same strict rule as the selector index: a candidate counts only if it re-encodes exactly.
 */
export function decodeWithSignatures(
  chainId: number,
  to: string,
  data: Hex,
  signatures: readonly string[],
): DecodedCall | null {
  if (size(data) < 4) return null;
  const target = getAddress(to);
  const selector = slice(data, 0, 4).toLowerCase() as Hex;
  const matches: Match[] = [];
  for (const sig of signatures) {
    let item: AbiFunction;
    try {
      item = parseAbiItem(`function ${sig}`) as AbiFunction;
    } catch {
      continue;
    }
    if (toFunctionSelector(item) !== selector) continue; // never trust a source's selector claim
    const m = tryDecode(item, data, false);
    if (m) matches.push(m);
  }
  if (matches.length === 0) return null;
  const [best, ...rest] = matches;
  const call = build(
    target,
    selector,
    best!,
    'guessed',
    findKnownContract(chainId, target)?.name ?? null,
    rest.map((r) => toFunctionSignature(r.item)),
  );
  expandNested(chainId, call, 0);
  return call;
}

/** Decode calls nested inside multicall / aggregate / Universal Router execute. */
function expandNested(chainId: number, call: DecodedCall, depth: number): void {
  const p = call.params;
  if (call.functionName === 'multicall') {
    const data = param(p, 'data');
    if (data?.kind === 'array') {
      call.inner = data.items
        .map((item) =>
          item.kind === 'bytes' ? decodeCall(chainId, call.to, item.value, depth + 1) : null,
        )
        .filter((c): c is DecodedCall => c !== null);
    }
  } else if (call.functionName === 'aggregate3' || call.functionName === 'aggregate') {
    const calls = param(p, 'calls');
    if (calls?.kind === 'array') {
      call.inner = calls.items.flatMap((c) => {
        if (c.kind !== 'tuple') return [];
        const target = c.fields.find((f) => f.name === 'target')?.value;
        const callData = asBytes(c.fields.find((f) => f.name === 'callData')?.value);
        if (target?.kind !== 'address' || !callData) return [];
        const d = decodeCall(chainId, target.value, callData, depth + 1);
        return d ? [d] : [];
      });
    }
  } else if (
    call.functionName === 'execute' &&
    call.signature.startsWith('execute(bytes,bytes[]')
  ) {
    const commands = asBytes(param(p, 'commands'));
    const inputs = param(p, 'inputs');
    if (commands && inputs?.kind === 'array') {
      const hexInputs = inputs.items.flatMap((i) => (i.kind === 'bytes' ? [i.value] : []));
      call.steps = decodeUniversalRouterSteps(commands, hexInputs) ?? undefined;
    }
  }
}

export function decodeTransaction(input: {
  chainId: number;
  to: string | null | undefined;
  data: Hex | null | undefined;
}): DecodeResult {
  const data = input.data && input.data !== '0x' ? input.data : null;
  if (!input.to) return { kind: 'deploy', bytecodeSize: data ? size(data) : 0 };
  if (!data) return { kind: 'native-transfer' };
  const call = decodeCall(input.chainId, input.to, data);
  if (call) return { kind: 'call', call };
  return {
    kind: 'unknown',
    to: getAddress(input.to),
    selector: size(data) >= 4 ? slice(data, 0, 4) : null,
    dataSize: size(data),
  };
}
