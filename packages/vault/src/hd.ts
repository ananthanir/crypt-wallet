import { HDKey } from '@scure/bip32';
import { bytesToHex, type Address, type Hex } from 'viem';
import { privateKeyToAddress } from 'viem/accounts';
import { wipe } from './encoding.js';

/** Standard Ethereum BIP-44 path, same as MetaMask: m/44'/60'/0'/0/{index} */
export const derivationPath = (index: number): string => `m/44'/60'/0'/0/${index}`;

export const MAX_ACCOUNTS = 1000;

export interface DerivedAccount {
  index: number;
  path: string;
  address: Address;
}

function assertIndex(index: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_ACCOUNTS) {
    throw new RangeError(`Account index out of range: ${index}`);
  }
}

/**
 * Derive the private key for an account. Caller owns the returned hex string;
 * the intermediate byte buffers are wiped.
 */
export function derivePrivateKey(seed: Uint8Array, index: number): Hex {
  assertIndex(index);
  const root = HDKey.fromMasterSeed(seed);
  const child = root.derive(derivationPath(index));
  const pk = child.privateKey;
  if (!pk) throw new Error('Derivation produced no private key');
  const hex = bytesToHex(pk);
  child.wipePrivateData();
  root.wipePrivateData();
  wipe(pk);
  return hex;
}

export function deriveAccount(seed: Uint8Array, index: number): DerivedAccount {
  const pk = derivePrivateKey(seed, index);
  return { index, path: derivationPath(index), address: privateKeyToAddress(pk) };
}
