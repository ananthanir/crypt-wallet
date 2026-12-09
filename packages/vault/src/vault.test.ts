import { describe, expect, it } from 'vitest';
import { recoverMessageAddress } from 'viem';
import {
  VAULT_FORMAT,
  CorruptVaultError,
  generateMnemonic,
  InvalidMnemonicError,
  InvalidPasswordError,
  isValidMnemonic,
  Keyring,
  KeyringLockedError,
  normalizeMnemonic,
  parseVault,
  changePassword,
  revealMnemonic,
  unknownWords,
  verifyPassword,
  WeakPasswordError,
  type EncryptedVault,
} from './index.js';

// Well-known public test mnemonic used by Hardhat/Anvil. Never use with real funds.
const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const ANVIL_0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const ANVIL_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const ANVIL_2 = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';

const PASSWORD = 'correct horse battery';
// Low scrypt cost to keep tests fast; production uses DEFAULT_SCRYPT (N = 2^17).
const FAST = { N: 2 ** 10 };

const clone = (v: EncryptedVault): EncryptedVault => JSON.parse(JSON.stringify(v));

describe('mnemonic', () => {
  it('generates valid 12 and 24 word phrases', () => {
    const m12 = generateMnemonic();
    const m24 = generateMnemonic(24);
    expect(m12.split(' ')).toHaveLength(12);
    expect(m24.split(' ')).toHaveLength(24);
    expect(isValidMnemonic(m12)).toBe(true);
    expect(isValidMnemonic(m24)).toBe(true);
    expect(generateMnemonic()).not.toBe(m12);
  });

  it('normalizes whitespace and case', () => {
    expect(normalizeMnemonic('  TEST test\n\ttest  ')).toBe('test test test');
    expect(isValidMnemonic(`  ${TEST_MNEMONIC.toUpperCase().replaceAll(' ', '\n')} `)).toBe(true);
  });

  it('rejects bad checksum, wrong length and unknown words', () => {
    expect(isValidMnemonic(TEST_MNEMONIC.replace('junk', 'test'))).toBe(false);
    expect(isValidMnemonic('test test test')).toBe(false);
    expect(unknownWords('test notaword junk')).toEqual(['notaword']);
  });
});

describe('Keyring', () => {
  it('derives the standard BIP-44 addresses', async () => {
    const { keyring } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    expect(keyring.getAccounts()).toEqual([
      { index: 0, path: "m/44'/60'/0'/0/0", address: ANVIL_0 },
    ]);
    const { account } = await keyring.addAccount();
    expect(account.address).toBe(ANVIL_1);
  });

  it('round-trips through the encrypted vault, keeping the account count', async () => {
    const { keyring } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    await keyring.addAccount();
    const { vault } = await keyring.addAccount();

    const stored = clone(vault);
    const reopened = await Keyring.unlock(stored, PASSWORD);
    expect(reopened.getAccounts().map((a) => a.address)).toEqual([ANVIL_0, ANVIL_1, ANVIL_2]);
  });

  it('gives overlapping addAccount calls distinct accounts (double click)', async () => {
    const { keyring } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    const [a, b] = await Promise.all([keyring.addAccount(), keyring.addAccount()]);
    expect([a.account.address, b.account.address]).toEqual([ANVIL_1, ANVIL_2]);
    const reopened = await Keyring.unlock(clone(b.vault), PASSWORD);
    expect(reopened.getAccounts()).toHaveLength(3);
  });

  it('stores no plaintext secrets', async () => {
    const { vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    const json = JSON.stringify(vault);
    expect(json).not.toContain('junk');
    expect(json).not.toContain(PASSWORD);
    expect(json.toLowerCase()).not.toContain(ANVIL_0.slice(2).toLowerCase());
  });

  it('uses a fresh IV for every seal', async () => {
    const { keyring, vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    const again = await keyring.serialize();
    expect(again.ciphertext.iv).not.toBe(vault.ciphertext.iv);
    expect(again.kdf.salt).toBe(vault.kdf.salt);
  });

  it('signs with the derived key', async () => {
    const { keyring } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    const signer = keyring.getSigner(ANVIL_0.toLowerCase());
    const signature = await signer.signMessage({ message: 'hello' });
    expect(await recoverMessageAddress({ message: 'hello', signature })).toBe(ANVIL_0);
    expect(() => keyring.getSigner(ANVIL_1)).toThrow(/not found/);
  });

  it('refuses all operations after lock', async () => {
    const { keyring } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    keyring.lock();
    expect(keyring.isLocked).toBe(true);
    expect(() => keyring.getAccounts()).toThrow(KeyringLockedError);
    expect(() => keyring.getSigner(ANVIL_0)).toThrow(KeyringLockedError);
    await expect(keyring.addAccount()).rejects.toThrow(KeyringLockedError);
  });

  it('rejects weak passwords and invalid mnemonics on create', async () => {
    await expect(Keyring.create('short', TEST_MNEMONIC, FAST)).rejects.toThrow(WeakPasswordError);
    await expect(
      Keyring.create(PASSWORD, TEST_MNEMONIC.replace('junk', 'test'), FAST),
    ).rejects.toThrow(InvalidMnemonicError);
  });
});

describe('vault security', () => {
  it('rejects a wrong password', async () => {
    const { vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    await expect(Keyring.unlock(vault, 'wrong password!')).rejects.toThrow(InvalidPasswordError);
    expect(await verifyPassword(vault, 'wrong password!')).toBe(false);
    expect(await verifyPassword(vault, PASSWORD)).toBe(true);
  });

  it('detects tampered ciphertext', async () => {
    const { vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    const t = clone(vault);
    const bytes = atob(t.ciphertext.data).split('');
    bytes[5] = String.fromCharCode(bytes[5]!.charCodeAt(0) ^ 1);
    t.ciphertext.data = btoa(bytes.join(''));
    await expect(Keyring.unlock(t, PASSWORD)).rejects.toThrow(InvalidPasswordError);
  });

  it('detects a tampered (authenticated) header', async () => {
    const { vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    const t = clone(vault);
    t.kdf.N = 2 ** 11; // still "safe" bounds, but not what was authenticated
    await expect(Keyring.unlock(t, PASSWORD)).rejects.toThrow(InvalidPasswordError);
  });

  it('refuses unsafe or malformed KDF params before deriving', async () => {
    const { vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    for (const mutate of [
      (v: EncryptedVault) => (v.kdf.N = 16),
      (v: EncryptedVault) => (v.kdf.N = 2 ** 24),
      (v: EncryptedVault) => (v.kdf.N = 3000),
      (v: EncryptedVault) => (v.kdf.r = 1),
      (v: EncryptedVault) => (v.kdf.salt = btoa('short')),
    ]) {
      const t = clone(vault);
      mutate(t);
      await expect(Keyring.unlock(t, PASSWORD)).rejects.toThrow(CorruptVaultError);
    }
  });

  it('rejects non-vault values from storage', () => {
    expect(() => parseVault(undefined)).toThrow(CorruptVaultError);
    expect(() => parseVault({ format: 'other' })).toThrow(CorruptVaultError);
  });

  it('changes password with a fresh salt', async () => {
    const { vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    const next = await changePassword(vault, PASSWORD, 'a brand new password', FAST);
    expect(next.kdf.salt).not.toBe(vault.kdf.salt);
    await expect(Keyring.unlock(next, PASSWORD)).rejects.toThrow(InvalidPasswordError);
    const k = await Keyring.unlock(next, 'a brand new password');
    expect(k.getAccounts()[0]!.address).toBe(ANVIL_0);
    await expect(changePassword(vault, 'wrong password!', 'whatever123', FAST)).rejects.toThrow(
      InvalidPasswordError,
    );
  });

  it('reveals the mnemonic only with the password', async () => {
    const { vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    expect(await revealMnemonic(vault, PASSWORD)).toBe(TEST_MNEMONIC);
    await expect(revealMnemonic(vault, 'wrong password!')).rejects.toThrow(InvalidPasswordError);
  });
});

describe('vaults saved before the rename', () => {
  // Written by the code as it was when the wallet was called ananth-wallet (public test phrase).
  const saved = {
    format: 'ananth-wallet-vault',
    version: 1,
    kdf: {
      name: 'scrypt',
      N: 1024,
      r: 8,
      p: 1,
      dkLen: 32,
      salt: 'JbLjaZthnxmEMIYO5wXE+/0UMZI5BCC+ARUXKFHIEhY=',
    },
    cipher: 'aes-256-gcm',
    ciphertext: {
      iv: 'sjH3OK7mYimEX/6Y',
      data: '2ewRj7hjiD7jk3SUbqlFJyvITkcid/jewPmFwxr5UEXrQ8F2RkVkSFMLMNUAoQGyljtwuzh0Z9AOgl66fNrAeAiAzzwS9W9x3PB3FOCdxZzGb/wacV7y+J6Pitb17v97HO7Pk5VN2vSo1oPIt1m48XJeSfdSZxY=',
    },
  };

  it('still open, and are saved with the new tag from then on', async () => {
    expect(saved.format).toBe('ananth-wallet-vault');
    const keyring = await Keyring.unlock(saved, PASSWORD);
    expect(keyring.getAccounts()[0]!.address).toBe(ANVIL_0);

    const { vault } = await keyring.addAccount();
    expect(vault.format).toBe(VAULT_FORMAT);
    expect((await Keyring.unlock(vault, PASSWORD)).getAccounts()).toHaveLength(2);
  });
});

describe('session key (service-worker restart)', () => {
  it('restores the same keyring from the exported session key', async () => {
    const { keyring } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    const { vault } = await keyring.addAccount();
    const sessionKey = keyring.exportSessionKey();
    const restored = await Keyring.unlockWithSessionKey(clone(vault), sessionKey);
    expect(restored.getAccounts().map((a) => a.address)).toEqual([ANVIL_0, ANVIL_1]);
  });

  it('rejects a wrong or garbage session key', async () => {
    const { vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    const other = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    await expect(
      Keyring.unlockWithSessionKey(vault, other.keyring.exportSessionKey()),
    ).rejects.toThrow(InvalidPasswordError);
    await expect(Keyring.unlockWithSessionKey(vault, '%%%')).rejects.toThrow(InvalidPasswordError);
    await expect(Keyring.unlockWithSessionKey(vault, btoa('short'))).rejects.toThrow(
      CorruptVaultError,
    );
  });

  it('cannot export after lock', async () => {
    const { keyring } = await Keyring.create(PASSWORD, TEST_MNEMONIC, FAST);
    keyring.lock();
    expect(() => keyring.exportSessionKey()).toThrow(KeyringLockedError);
  });
});

describe('production KDF cost', () => {
  it('derives with default params (N = 2^17) in reasonable time', async () => {
    const start = performance.now();
    const { vault } = await Keyring.create(PASSWORD, TEST_MNEMONIC);
    const ms = performance.now() - start;
    expect(vault.kdf.N).toBe(2 ** 17);
    console.warn(`scrypt N=2^17 create took ${ms.toFixed(0)} ms`);
  });
});
