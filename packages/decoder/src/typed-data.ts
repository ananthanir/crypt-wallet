/**
 * EIP-712 typed data (eth_signTypedData_v4): parse, validate, render as a field tree,
 * and recognise the signatures that move money (ERC-2612 / DAI permits, Permit2, Seaport).
 */
import {
  getAddress,
  isAddressEqual,
  validateTypedData,
  type Address,
  type TypedDataDefinition,
} from 'viem';
import { PERMIT2_ADDRESS } from './contracts';
import { formatTimestamp, hasHiddenChars } from './format';
import { Describer, UNLIMITED_THRESHOLD, type Resolver } from './interpret';
import type { DecodedParam, DecodedValue, Description } from './types';
import { collectStrings, toDecodedValue } from './values';

type Field = { name: string; type: string };

export interface TypedData {
  domain: Record<string, unknown>;
  types: Record<string, Field[]>;
  primaryType: string;
  message: Record<string, unknown>;
}

export class TypedDataError extends Error {}

/** Accepts the JSON string dapps send (or an object) and validates it against its own types. */
export function parseTypedData(raw: unknown): TypedData {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      throw new TypedDataError('Typed data is not valid JSON');
    }
  }
  const td = obj as Partial<TypedData> | null;
  if (
    !td ||
    typeof td !== 'object' ||
    typeof td.primaryType !== 'string' ||
    !td.types ||
    typeof td.types !== 'object' ||
    !td.message ||
    typeof td.message !== 'object'
  ) {
    throw new TypedDataError('Typed data must have types, primaryType and message');
  }
  const domain = (td.domain ?? {}) as Record<string, unknown>;
  if (typeof domain !== 'object' || Array.isArray(domain))
    throw new TypedDataError('Typed data domain must be an object');
  if (!td.types[td.primaryType]) throw new TypedDataError(`Unknown primaryType ${td.primaryType}`);
  checkDomainFields(domain, td.types.EIP712Domain);
  try {
    validateTypedData({
      domain: normalizeDomain(domain),
      types: td.types,
      primaryType: td.primaryType,
      message: td.message,
    } as unknown as TypedDataDefinition);
  } catch (e) {
    throw new TypedDataError(
      `Invalid typed data: ${(e as { shortMessage?: string }).shortMessage ?? (e as Error).message}`,
    );
  }
  return { domain, types: td.types, primaryType: td.primaryType, message: td.message };
}

/** The EIP-712 domain fields and their types. */
const DOMAIN_FIELDS: Record<string, string> = {
  name: 'string',
  version: 'string',
  chainId: 'uint256',
  verifyingContract: 'address',
  salt: 'bytes32',
};

/**
 * Every domain field shown must be one that is signed, and the other way round. Only the
 * fields named in `EIP712Domain` are hashed (or, without it, only the standard ones), so a
 * site could otherwise show a chain or contract that the signature isn't bound to.
 */
function checkDomainFields(domain: Record<string, unknown>, declared: Field[] | undefined): void {
  const present = Object.keys(domain).filter((k) => domain[k] !== undefined);
  for (const k of present) {
    if (!Object.hasOwn(DOMAIN_FIELDS, k)) {
      throw new TypedDataError(`Unsupported domain field "${k}"`);
    }
    if (domain[k] === null) throw new TypedDataError(`Domain field "${k}" is empty`);
  }
  if (declared === undefined) return;
  if (!Array.isArray(declared)) throw new TypedDataError('EIP712Domain must be a list of fields');
  const names = declared.map((f) => f?.name);
  for (const f of declared) {
    if (!f || !Object.hasOwn(DOMAIN_FIELDS, f.name) || DOMAIN_FIELDS[f.name] !== f.type) {
      throw new TypedDataError(`EIP712Domain field "${f?.name}" is not a standard domain field`);
    }
  }
  const mismatch =
    new Set(names).size !== names.length ||
    names.length !== present.length ||
    present.some((k) => !names.includes(k));
  if (mismatch) {
    throw new TypedDataError(
      'EIP712Domain does not list exactly the fields in the domain, so what is shown would not be what is signed',
    );
  }
}

/** viem expects chainId as number/bigint; dapps often send strings or hex. */
export function normalizeDomain(domain: Record<string, unknown>): Record<string, unknown> {
  const out = { ...domain };
  if (out.chainId !== undefined) out.chainId = Number(BigInt(out.chainId as string | number));
  return out;
}

export function typedDataChainId(td: TypedData): number | null {
  const c = td.domain.chainId;
  if (c === undefined || c === null) return null;
  try {
    return Number(BigInt(c as string | number));
  } catch {
    return null;
  }
}

/** Arguments for viem's signTypedData. */
export function toViemTypedData(td: TypedData): TypedDataDefinition {
  return {
    domain: normalizeDomain(td.domain),
    types: td.types,
    primaryType: td.primaryType,
    message: td.message,
  } as unknown as TypedDataDefinition;
}

function typedValue(types: TypedData['types'], type: string, value: unknown): DecodedValue {
  const arr = /^(.*)\[(\d*)\]$/.exec(type);
  if (arr) {
    return {
      kind: 'array',
      type,
      items: (Array.isArray(value) ? value : []).map((v) => typedValue(types, arr[1]!, v)),
    };
  }
  const struct = types[type];
  if (struct) {
    const obj = (value ?? {}) as Record<string, unknown>;
    return { kind: 'tuple', type, fields: struct.map((f) => typedParam(types, f, obj[f.name])) };
  }
  if (type.startsWith('uint') || type.startsWith('int')) {
    return { kind: 'number', type, value: BigInt(value as string | number).toString() };
  }
  return toDecodedValue({ type }, value);
}

function typedParam(types: TypedData['types'], f: Field, value: unknown): DecodedParam {
  return { name: f.name, type: f.type, value: typedValue(types, f.type, value) };
}

/** The message as a field tree for display. */
export function typedMessageFields(td: TypedData): DecodedParam[] {
  return (td.types[td.primaryType] ?? []).map((f) => typedParam(td.types, f, td.message[f.name]));
}

const big = (v: unknown): bigint | null => {
  try {
    return v === undefined || v === null ? null : BigInt(v as string | number);
  } catch {
    return null;
  }
};
const addr = (v: unknown): Address | null => {
  try {
    return typeof v === 'string' ? getAddress(v) : null;
  } catch {
    return null;
  }
};

export async function describeTypedData(
  td: TypedData,
  ctx: { chainId: number; from: Address; native: { symbol: string; decimals: number } },
  resolve: Resolver,
): Promise<Description> {
  const d = new Describer({ ...ctx, value: 0n }, resolve);
  const m = td.message;
  const verifying = addr(td.domain.verifyingContract);
  const appName = typeof td.domain.name === 'string' ? td.domain.name : null;

  const texts = [
    ...Object.values(td.domain).filter((v): v is string => typeof v === 'string'),
    ...collectStrings(typedMessageFields(td)),
  ];
  if (texts.some(hasHiddenChars)) {
    d.warn(
      'danger',
      'Some text in this request contains hidden or direction-changing characters, so it may not say what it appears to say. They are shown as [U+…] markers.',
    );
  }

  const chainId = typedDataChainId(td);
  if (chainId !== null && chainId !== ctx.chainId) {
    d.warn(
      'danger',
      `This signature is for chain ${chainId}, but the wallet is on chain ${ctx.chainId}.`,
    );
  } else if (chainId === null) {
    d.warn(
      'warning',
      'This signature does not name a network, so it could also be used on other networks where the same app or contract exists.',
    );
  }

  let summary: string | null = null;
  const permitWarning = (spender: Address) =>
    d
      .name(spender)
      .then((n) =>
        d.warn(
          'warning',
          `Signing this lets ${n} move your tokens later without asking you again. Scam sites often ask for permit signatures.`,
        ),
      );

  // ERC-2612 permit, and the DAI-style permit (holder/allowed)
  if (td.primaryType === 'Permit' && verifying && addr(m.spender)) {
    const spender = addr(m.spender)!;
    await d.checkSpender(spender, 'spender');
    await permitWarning(spender);
    const deadline = big(m.deadline) ?? big(m.expiry);
    const until = deadline !== null && deadline !== 0n ? ` until ${formatTimestamp(deadline)}` : '';
    if (typeof m.allowed === 'boolean') {
      summary = m.allowed
        ? `Allow ${await d.name(spender)} to spend unlimited ${await d.tokenSymbol(verifying)}${until}`
        : `Remove ${await d.name(spender)}'s permission to spend your ${await d.tokenSymbol(verifying)}`;
    } else {
      const value = big(m.value) ?? 0n;
      if (value >= UNLIMITED_THRESHOLD) {
        d.warn('warning', 'The amount is unlimited.');
      }
      summary = `Allow ${await d.name(spender)} to spend ${await d.tokenAmount(verifying, value, { unlimitedOk: true })}${until}`;
    }
  }

  // Uniswap Permit2
  else if (verifying && isAddressEqual(verifying, PERMIT2_ADDRESS)) {
    const spender = addr(m.spender);
    if (spender) {
      await d.checkSpender(spender, 'spender');
      await permitWarning(spender);
    }
    const who = spender ? await d.name(spender) : 'someone';
    const describeDetail = async (det: Record<string, unknown>) => {
      const token = addr(det.token)!;
      const amount = big(det.amount) ?? 0n;
      const exp = big(det.expiration);
      return `${await d.tokenAmount(token, amount, { unlimitedOk: true })}${exp ? ` until ${formatTimestamp(exp)}` : ''}`;
    };
    if (td.primaryType === 'PermitSingle' && m.details) {
      summary = `Allow ${who} to spend ${await describeDetail(m.details as Record<string, unknown>)} through Permit2`;
    } else if (td.primaryType === 'PermitBatch' && Array.isArray(m.details)) {
      const parts = [];
      for (const det of m.details) parts.push(await describeDetail(det as Record<string, unknown>));
      summary = `Allow ${who} to spend ${parts.join(', ')} through Permit2`;
    } else if (td.primaryType.startsWith('Permit') && td.primaryType.includes('TransferFrom')) {
      const permitted = Array.isArray(m.permitted) ? m.permitted : [m.permitted];
      const parts = [];
      for (const p of permitted as Record<string, unknown>[]) {
        parts.push(await d.tokenAmount(addr(p.token)!, big(p.amount) ?? 0n));
      }
      summary = `Allow ${who} to transfer ${parts.join(', ')} from your account (one time)`;
    }
  }

  // Seaport marketplace order
  else if (td.primaryType === 'OrderComponents' && Array.isArray(m.offer)) {
    d.warn(
      'warning',
      'This creates a marketplace order. When someone fills it, the offered items leave your wallet. Check the price and that you are on the real marketplace.',
    );
    summary = `Create a ${appName ?? 'marketplace'} order offering ${m.offer.length} item${m.offer.length === 1 ? '' : 's'}`;
  }

  if (!summary) {
    summary = `Sign ${td.primaryType} data for ${appName ?? (verifying ? await d.name(verifying) : 'this site')}`;
  }
  return { summary, warnings: d.warnings };
}
