import {
  assertSafeScryptParams,
  decrypt,
  deriveKey,
  deriveKeyBytes,
  encrypt,
  importAesKey,
  newScryptParams,
  type Ciphertext,
  type ScryptParams,
} from './crypto.js';
import { bytesToUtf8, utf8ToBytes, wipe } from './encoding.js';
import { CorruptVaultError, InvalidPasswordError, WeakPasswordError } from './errors.js';
import { MAX_ACCOUNTS } from './hd.js';
import { assertValidMnemonic } from './mnemonic.js';

export const VAULT_FORMAT = 'anfinia-vault';
/** The tag on vaults saved before the wallet was renamed. Read, never written. */
const LEGACY_VAULT_FORMAT = 'ananth-wallet-vault';
export const VAULT_VERSION = 1;
export { MIN_PASSWORD_LENGTH } from './ui.js';
import { MIN_PASSWORD_LENGTH } from './ui.js';

/** What is persisted to chrome.storage.local. Contains no secrets in the clear. */
export interface EncryptedVault {
  format: typeof VAULT_FORMAT | typeof LEGACY_VAULT_FORMAT;
  version: typeof VAULT_VERSION;
  kdf: ScryptParams;
  cipher: 'aes-256-gcm';
  ciphertext: Ciphertext;
}

/** Decrypted vault contents. Only ever held in the background service worker's memory. */
export interface VaultData {
  version: 1;
  mnemonic: string;
  /** Number of HD accounts derived (indices 0..accountCount-1). */
  accountCount: number;
}

export interface KdfCost {
  N: number;
}

export function assertPasswordPolicy(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new WeakPasswordError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
}

/** Header bytes authenticated (not encrypted) alongside the ciphertext. Fixed key order. */
function headerAad(v: Pick<EncryptedVault, 'format' | 'version' | 'kdf' | 'cipher'>): Uint8Array {
  const { name, N, r, p, dkLen, salt } = v.kdf;
  return utf8ToBytes(
    JSON.stringify({
      format: v.format,
      version: v.version,
      kdf: { name, N, r, p, dkLen, salt },
      cipher: v.cipher,
    }),
  );
}

/** Validate an untrusted value read from storage. */
export function parseVault(value: unknown): EncryptedVault {
  const v = value as Partial<EncryptedVault> | null;
  if (!v || typeof v !== 'object') throw new CorruptVaultError('Vault is missing');
  if (v.format !== VAULT_FORMAT && v.format !== LEGACY_VAULT_FORMAT)
    throw new CorruptVaultError('Not an Anfinia vault');
  if (v.version !== VAULT_VERSION) throw new CorruptVaultError(`Unsupported vault version`);
  if (v.cipher !== 'aes-256-gcm') throw new CorruptVaultError('Unsupported cipher');
  if (!v.kdf || typeof v.kdf !== 'object') throw new CorruptVaultError('Missing KDF params');
  assertSafeScryptParams(v.kdf);
  const ct = v.ciphertext;
  if (!ct || typeof ct.iv !== 'string' || typeof ct.data !== 'string') {
    throw new CorruptVaultError('Missing ciphertext');
  }
  return v as EncryptedVault;
}

function parseVaultData(bytes: Uint8Array): VaultData {
  let d: Partial<VaultData>;
  try {
    d = JSON.parse(bytesToUtf8(bytes)) as Partial<VaultData>;
  } catch {
    throw new CorruptVaultError('Decrypted vault is not valid JSON');
  }
  if (
    d.version !== 1 ||
    typeof d.mnemonic !== 'string' ||
    !Number.isInteger(d.accountCount) ||
    (d.accountCount as number) < 1 ||
    (d.accountCount as number) > MAX_ACCOUNTS
  ) {
    throw new CorruptVaultError('Decrypted vault has an invalid shape');
  }
  return { version: 1, mnemonic: assertValidMnemonic(d.mnemonic), accountCount: d.accountCount! };
}

/** Encrypt vault data with an already-derived key (fresh IV each time). */
export async function sealVault(
  key: CryptoKey,
  kdf: ScryptParams,
  data: VaultData,
): Promise<EncryptedVault> {
  const header = {
    format: VAULT_FORMAT,
    version: VAULT_VERSION,
    kdf,
    cipher: 'aes-256-gcm',
  } as const;
  const pt = utf8ToBytes(JSON.stringify(data));
  try {
    const ciphertext = await encrypt(key, pt, headerAad(header));
    return { ...header, ciphertext };
  } finally {
    wipe(pt);
  }
}

export interface OpenedVault {
  data: VaultData;
  key: CryptoKey;
  kdf: ScryptParams;
  /** Raw vault key. Kept only so the background can survive service-worker restarts. */
  rawKey: Uint8Array;
}

/**
 * Decrypt with raw key bytes (e.g. restored from chrome.storage.session).
 * Takes ownership of `rawKey`: it is wiped if opening fails.
 */
export async function openVaultWithKey(stored: unknown, rawKey: Uint8Array): Promise<OpenedVault> {
  try {
    const vault = parseVault(stored);
    const key = await importAesKey(rawKey);
    const pt = await decrypt(key, vault.ciphertext, headerAad(vault));
    try {
      return { data: parseVaultData(pt), key, kdf: vault.kdf, rawKey };
    } finally {
      wipe(pt);
    }
  } catch (e) {
    wipe(rawKey);
    throw e;
  }
}

/** Derive the key from the password and decrypt. Throws InvalidPasswordError on a wrong password. */
export async function openVault(stored: unknown, password: string): Promise<OpenedVault> {
  const vault = parseVault(stored);
  return openVaultWithKey(vault, await deriveKeyBytes(password, vault.kdf));
}

/** Create a brand-new encrypted vault from a mnemonic. */
export async function createVault(
  password: string,
  mnemonic: string,
  cost?: KdfCost,
): Promise<OpenedVault & { vault: EncryptedVault }> {
  assertPasswordPolicy(password);
  const data: VaultData = { version: 1, mnemonic: assertValidMnemonic(mnemonic), accountCount: 1 };
  const kdf = newScryptParams(cost);
  const rawKey = await deriveKeyBytes(password, kdf);
  const key = await importAesKey(rawKey);
  const vault = await sealVault(key, kdf, data);
  return { vault, data, key, kdf, rawKey };
}

/** Re-encrypt under a new password with a fresh salt. */
export async function changePassword(
  stored: unknown,
  oldPassword: string,
  newPassword: string,
  cost?: KdfCost,
): Promise<EncryptedVault> {
  assertPasswordPolicy(newPassword);
  const { data } = await openVault(stored, oldPassword);
  const kdf = newScryptParams(cost ?? { N: parseVault(stored).kdf.N });
  const key = await deriveKey(newPassword, kdf);
  return sealVault(key, kdf, data);
}

/** Return the secret recovery phrase. Always requires the password, even if unlocked. */
export async function revealMnemonic(stored: unknown, password: string): Promise<string> {
  const { data } = await openVault(stored, password);
  return data.mnemonic;
}

/** True if `password` opens the vault. Never throws for a wrong password. */
export async function verifyPassword(stored: unknown, password: string): Promise<boolean> {
  try {
    await openVault(stored, password);
    return true;
  } catch (e) {
    if (e instanceof InvalidPasswordError) return false;
    throw e;
  }
}
