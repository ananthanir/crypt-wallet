import { getAddress, isAddressEqual, type Address } from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import type { ScryptParams } from './crypto.js';
import { base64ToBytes, bytesToBase64, wipe } from './encoding.js';
import { InvalidPasswordError, KeyringLockedError, UnknownAccountError } from './errors.js';
import { deriveAccount, derivePrivateKey, MAX_ACCOUNTS, type DerivedAccount } from './hd.js';
import { mnemonicToSeed } from './mnemonic.js';
import {
  createVault,
  openVault,
  openVaultWithKey,
  sealVault,
  type EncryptedVault,
  type KdfCost,
  type OpenedVault,
  type VaultData,
} from './vault.js';

interface UnlockedState {
  key: CryptoKey;
  rawKey: Uint8Array;
  kdf: ScryptParams;
  data: VaultData;
  seed: Uint8Array;
  accounts: DerivedAccount[];
}

/**
 * The unlocked wallet. Lives only in the background service worker.
 * Never pass this object, the seed, or private keys to the popup or a web page.
 */
export class Keyring {
  #state: UnlockedState | null;

  private constructor(state: UnlockedState) {
    this.#state = state;
  }

  private static async fromOpened(opened: OpenedVault): Promise<Keyring> {
    const seed = await mnemonicToSeed(opened.data.mnemonic);
    const accounts = Array.from({ length: opened.data.accountCount }, (_, i) =>
      deriveAccount(seed, i),
    );
    return new Keyring({ ...opened, seed, accounts });
  }

  /** Create a new wallet. Persist the returned `vault`. */
  static async create(
    password: string,
    mnemonic: string,
    cost?: KdfCost,
  ): Promise<{ keyring: Keyring; vault: EncryptedVault }> {
    const created = await createVault(password, mnemonic, cost);
    return { keyring: await Keyring.fromOpened(created), vault: created.vault };
  }

  static async unlock(stored: unknown, password: string): Promise<Keyring> {
    return Keyring.fromOpened(await openVault(stored, password));
  }

  /**
   * Restore after a service-worker restart, using the key saved by `exportSessionKey`.
   * Throws InvalidPasswordError if the key does not match the vault.
   */
  static async unlockWithSessionKey(stored: unknown, sessionKey: string): Promise<Keyring> {
    let raw: Uint8Array;
    try {
      raw = base64ToBytes(sessionKey);
    } catch {
      throw new InvalidPasswordError();
    }
    return Keyring.fromOpened(await openVaultWithKey(stored, raw));
  }

  /**
   * The raw vault key, base64. Store it ONLY in chrome.storage.session (memory-only,
   * cleared when the browser closes, not readable by content scripts). Never persist it to disk.
   */
  exportSessionKey(): string {
    return bytesToBase64(this.#unlocked().rawKey);
  }

  get isLocked(): boolean {
    return this.#state === null;
  }

  #unlocked(): UnlockedState {
    if (!this.#state) throw new KeyringLockedError();
    return this.#state;
  }

  getAccounts(): DerivedAccount[] {
    return this.#unlocked().accounts.map((a) => ({ ...a }));
  }

  hasAccount(address: string): boolean {
    return this.#unlocked().accounts.some((a) => isAddressEqual(a.address, address as Address));
  }

  #adding: Promise<unknown> = Promise.resolve();

  /**
   * Derive the next HD account. Persist the returned `vault` (account count changed).
   * Overlapping calls run one after another, so each gets its own index.
   */
  addAccount(): Promise<{ account: DerivedAccount; vault: EncryptedVault }> {
    const run = this.#adding.then(async () => {
      const s = this.#unlocked();
      if (s.accounts.length >= MAX_ACCOUNTS) throw new RangeError('Account limit reached');
      const account = deriveAccount(s.seed, s.accounts.length);
      const data: VaultData = { ...s.data, accountCount: s.data.accountCount + 1 };
      const vault = await sealVault(s.key, s.kdf, data);
      s.data = data;
      s.accounts.push(account);
      return { account: { ...account }, vault };
    });
    this.#adding = run.catch(() => undefined);
    return run;
  }

  /** Re-encrypt current state (fresh IV). */
  async serialize(): Promise<EncryptedVault> {
    const s = this.#unlocked();
    return sealVault(s.key, s.kdf, s.data);
  }

  /**
   * A viem account for signing. Only use inside the background, after the user approved
   * the request. Do not cache it beyond the signing call.
   */
  getSigner(address: string): PrivateKeyAccount {
    const s = this.#unlocked();
    const acct = s.accounts.find((a) => isAddressEqual(a.address, getAddress(address)));
    if (!acct) throw new UnknownAccountError(address);
    return privateKeyToAccount(derivePrivateKey(s.seed, acct.index));
  }

  /** Drop all secrets from memory. Best-effort: byte buffers are zeroed; strings can't be. */
  lock(): void {
    if (!this.#state) return;
    wipe(this.#state.seed, this.#state.rawKey);
    this.#state = null;
  }
}
