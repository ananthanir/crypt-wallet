import { scryptAsync } from '@noble/hashes/scrypt.js';
import { base64ToBytes, bytesToBase64, randomBytes, utf8ToBytes, wipe } from './encoding.js';
import { CorruptVaultError, InvalidPasswordError } from './errors.js';

/**
 * scrypt parameters. N = 2^17, r = 8, p = 1 uses 128 MiB and takes roughly 0.5–1.5 s,
 * which makes offline password guessing expensive while unlock still feels acceptable.
 */
export interface ScryptParams {
  name: 'scrypt';
  N: number;
  r: number;
  p: number;
  dkLen: 32;
  /** base64 */
  salt: string;
}

export const DEFAULT_SCRYPT = { N: 2 ** 17, r: 8, p: 1 } as const;

/**
 * Bounds applied when reading a stored vault, so a tampered vault cannot downgrade
 * the KDF to something trivially brute-forceable, or request absurd memory.
 */
const MIN_N = 2 ** 10; // tests only; production always writes DEFAULT_SCRYPT
const MAX_N = 2 ** 20;

export function assertSafeScryptParams(k: ScryptParams): void {
  const isPow2 = (n: number) => Number.isInteger(n) && n > 1 && (n & (n - 1)) === 0;
  if (
    k.name !== 'scrypt' ||
    !isPow2(k.N) ||
    k.N < MIN_N ||
    k.N > MAX_N ||
    k.r !== 8 ||
    k.p !== 1 ||
    k.dkLen !== 32 ||
    typeof k.salt !== 'string' ||
    base64ToBytes(k.salt).length !== 32
  ) {
    throw new CorruptVaultError('Unsupported or unsafe key-derivation parameters');
  }
}

export function newScryptParams(cost: { N: number } = DEFAULT_SCRYPT): ScryptParams {
  const params: ScryptParams = {
    name: 'scrypt',
    N: cost.N,
    r: DEFAULT_SCRYPT.r,
    p: DEFAULT_SCRYPT.p,
    dkLen: 32,
    salt: bytesToBase64(randomBytes(32)),
  };
  assertSafeScryptParams(params);
  return params;
}

/** Derive the raw 32-byte vault key from the password. Caller must wipe it. */
export async function deriveKeyBytes(password: string, kdf: ScryptParams): Promise<Uint8Array> {
  assertSafeScryptParams(kdf);
  const pw = utf8ToBytes(password.normalize('NFKC'));
  try {
    return await scryptAsync(pw, base64ToBytes(kdf.salt), {
      N: kdf.N,
      r: kdf.r,
      p: kdf.p,
      dkLen: kdf.dkLen,
    });
  } finally {
    wipe(pw);
  }
}

/** Import raw key bytes as a non-extractable AES-256-GCM key. Does not wipe `raw`. */
export async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.length !== 32) throw new CorruptVaultError('Invalid key length');
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/** Derive a non-extractable AES-256-GCM key from the password. */
export async function deriveKey(password: string, kdf: ScryptParams): Promise<CryptoKey> {
  const raw = await deriveKeyBytes(password, kdf);
  try {
    return await importAesKey(raw);
  } finally {
    wipe(raw);
  }
}

export interface Ciphertext {
  /** base64, 12 bytes */
  iv: string;
  /** base64, includes the 16-byte GCM tag */
  data: string;
}

/**
 * AES-256-GCM. `aad` (additional authenticated data) binds the vault header to the ciphertext,
 * so changing the version or KDF params makes decryption fail.
 */
export async function encrypt(
  key: CryptoKey,
  plaintext: Uint8Array,
  aad: Uint8Array,
): Promise<Ciphertext> {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource },
    key,
    plaintext as BufferSource,
  );
  return { iv: bytesToBase64(iv), data: bytesToBase64(new Uint8Array(ct)) };
}

export async function decrypt(
  key: CryptoKey,
  ciphertext: Ciphertext,
  aad: Uint8Array,
): Promise<Uint8Array> {
  let iv: Uint8Array;
  let data: Uint8Array;
  try {
    iv = base64ToBytes(ciphertext.iv);
    data = base64ToBytes(ciphertext.data);
  } catch {
    throw new CorruptVaultError('Vault ciphertext is not valid base64');
  }
  if (iv.length !== 12) throw new CorruptVaultError('Invalid IV length');
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource },
      key,
      data as BufferSource,
    );
    return new Uint8Array(pt);
  } catch {
    // GCM auth failure: wrong password or tampered data. Indistinguishable by design.
    throw new InvalidPasswordError();
  }
}
