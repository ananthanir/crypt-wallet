import { getAddress, type AbiParameter, type Hex } from 'viem';
import type { DecodedParam, DecodedValue } from './types';

type Param = Pick<AbiParameter, 'type' | 'name'> & { components?: readonly AbiParameter[] };

/** Convert a viem-decoded ABI value into a JSON-safe DecodedValue, following the ABI type. */
export function toDecodedValue(param: Param, value: unknown): DecodedValue {
  const { type } = param;

  const arrayMatch = /^(.*)\[(\d*)\]$/.exec(type);
  if (arrayMatch) {
    const element: Param = { ...param, type: arrayMatch[1]! };
    return {
      kind: 'array',
      type,
      items: (value as unknown[]).map((v) => toDecodedValue(element, v)),
    };
  }
  if (type === 'tuple') {
    const components = param.components ?? [];
    const get = (c: AbiParameter, i: number) =>
      Array.isArray(value) ? value[i] : (value as Record<string, unknown>)[c.name ?? String(i)];
    return { kind: 'tuple', type, fields: components.map((c, i) => toDecodedParam(c, get(c, i))) };
  }
  if (type === 'address') return { kind: 'address', type, value: getAddress(value as string) };
  if (type === 'bool') return { kind: 'bool', type, value: Boolean(value) };
  if (type === 'string') return { kind: 'string', type, value: String(value) };
  if (type.startsWith('uint') || type.startsWith('int')) {
    return { kind: 'number', type, value: BigInt(value as bigint | number).toString() };
  }
  if (type.startsWith('bytes')) return { kind: 'bytes', type, value: value as Hex };
  return { kind: 'string', type, value: String(value) };
}

export function toDecodedParam(param: Param, value: unknown): DecodedParam {
  return {
    name: param.name || null,
    type: displayType(param),
    value: toDecodedValue(param, value),
  };
}

function displayType(param: Param): string {
  if (!param.type.startsWith('tuple')) return param.type;
  const inner = (param.components ?? []).map((c) => displayType(c)).join(',');
  return `(${inner})${param.type.slice('tuple'.length)}`;
}

export function toDecodedParams(
  params: readonly Param[],
  values: readonly unknown[],
): DecodedParam[] {
  return params.map((p, i) => toDecodedParam(p, values[i]));
}

/** Find a named parameter (case-sensitive), optionally inside a single tuple param. */
export function param(params: DecodedParam[], name: string): DecodedValue | undefined {
  const direct = params.find((p) => p.name === name);
  if (direct) return direct.value;
  if (params.length === 1 && params[0]!.value.kind === 'tuple') {
    return params[0]!.value.fields.find((f) => f.name === name)?.value;
  }
  return undefined;
}

export const asBigInt = (v: DecodedValue | undefined): bigint | null =>
  v?.kind === 'number' ? BigInt(v.value) : null;
export const asAddress = (v: DecodedValue | undefined) => (v?.kind === 'address' ? v.value : null);
export const asAddresses = (v: DecodedValue | undefined) =>
  v?.kind === 'array' ? v.items.flatMap((i) => (i.kind === 'address' ? [i.value] : [])) : null;
export const asBytes = (v: DecodedValue | undefined) => (v?.kind === 'bytes' ? v.value : null);
export const asBool = (v: DecodedValue | undefined) => (v?.kind === 'bool' ? v.value : null);

/** Every address appearing anywhere in the params (for labelling in the UI). */
export function collectAddresses(params: DecodedParam[], out = new Set<string>()): Set<string> {
  const walk = (v: DecodedValue) => {
    if (v.kind === 'address') out.add(v.value);
    else if (v.kind === 'array') v.items.forEach(walk);
    else if (v.kind === 'tuple') v.fields.forEach((f) => walk(f.value));
  };
  params.forEach((p) => walk(p.value));
  return out;
}

/** Every string value anywhere in the params (to check for hidden characters). */
export function collectStrings(params: DecodedParam[], out: string[] = []): string[] {
  const walk = (v: DecodedValue) => {
    if (v.kind === 'string') out.push(v.value);
    else if (v.kind === 'array') v.items.forEach(walk);
    else if (v.kind === 'tuple') v.fields.forEach((f) => walk(f.value));
  };
  params.forEach((p) => walk(p.value));
  return out;
}
