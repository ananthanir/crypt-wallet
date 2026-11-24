/**
 * All networks the wallet can use: built-ins (optionally with the user's own RPC) plus
 * user/dapp-added networks. Kept in memory and synchronised with chrome.storage.local, so
 * lookups stay synchronous for the rest of the background code. Await `registryReady`
 * before handling a request.
 */
import {
  customToNetwork,
  getBuiltinNetwork,
  NETWORKS,
  toNetworkInfo,
  withRpcOverride,
  type CustomNetworkDef,
  type Network,
  type NetworkInfo,
} from '@ananth-wallet/networks';
import { serialized } from './serial';

const KEY_CUSTOM = 'customNetworks';
const KEY_RPC = 'rpcOverrides';

let custom: CustomNetworkDef[] = [];
let overrides: Record<string, string> = {};
const changeListeners: (() => void)[] = [];

async function load(): Promise<void> {
  const got = await chrome.storage.local.get([KEY_CUSTOM, KEY_RPC]);
  custom = (got[KEY_CUSTOM] ?? []) as CustomNetworkDef[];
  overrides = (got[KEY_RPC] ?? {}) as Record<string, string>;
  changeListeners.forEach((l) => l());
}

// Guarded so modules importing this can be unit-tested outside the extension.
const hasChrome = typeof chrome !== 'undefined' && !!chrome.storage;
export const registryReady: Promise<void> = hasChrome ? load() : Promise.resolve();

if (hasChrome)
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area === 'local' && (KEY_CUSTOM in changes || KEY_RPC in changes)) void load();
  });

/** Called whenever networks or RPCs change (e.g. to drop cached RPC clients). */
export function onRegistryChange(listener: () => void): void {
  changeListeners.push(listener);
}

function resolve(net: Network): Network {
  const o = overrides[net.chainId];
  return o ? withRpcOverride(net, o) : net;
}

export function allNetworks(): Network[] {
  return [...NETWORKS.map(resolve), ...custom.map(customToNetwork)];
}

export function findNetwork(chainId: number): Network | undefined {
  const builtin = getBuiltinNetwork(chainId);
  if (builtin) return resolve(builtin);
  const def = custom.find((c) => c.chainId === chainId);
  return def ? customToNetwork(def) : undefined;
}

export function network(chainId: number): Network {
  const n = findNetwork(chainId);
  if (!n) throw new Error(`Unknown network: ${chainId}`);
  return n;
}

export function isBuiltin(chainId: number): boolean {
  return getBuiltinNetwork(chainId) !== undefined;
}

export function networkInfos(): NetworkInfo[] {
  return allNetworks().map((n) =>
    toNetworkInfo(n, !n.custom && overrides[n.chainId] !== undefined),
  );
}

export function customNetwork(chainId: number): CustomNetworkDef | undefined {
  return custom.find((c) => c.chainId === chainId);
}

// Updates apply to the in-memory copy at once (so the next lookup sees them) and are written
// one at a time, so a slow write can never overwrite a newer one.
function persist(key: string, value: () => unknown): Promise<void> {
  changeListeners.forEach((l) => l());
  return serialized(key, () => chrome.storage.local.set({ [key]: value() }));
}

export function saveCustomNetwork(def: CustomNetworkDef): Promise<void> {
  if (isBuiltin(def.chainId))
    return Promise.reject(new Error('This chain is built in; set a custom RPC for it instead'));
  custom = [...custom.filter((c) => c.chainId !== def.chainId), def];
  return persist(KEY_CUSTOM, () => custom);
}

export function removeCustomNetwork(chainId: number): Promise<void> {
  custom = custom.filter((c) => c.chainId !== chainId);
  return persist(KEY_CUSTOM, () => custom);
}

export function setRpcOverride(chainId: number, rpcUrl: string | null): Promise<void> {
  if (!isBuiltin(chainId))
    return Promise.reject(
      new Error('Custom networks have their own RPC; edit the network instead'),
    );
  const next = { ...overrides };
  if (rpcUrl) next[chainId] = rpcUrl;
  else delete next[chainId];
  overrides = next;
  return persist(KEY_RPC, () => overrides);
}
