export class VaultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** Wrong password, or the vault ciphertext/header was tampered with (AES-GCM auth failed). */
export class InvalidPasswordError extends VaultError {
  constructor() {
    super('Incorrect password');
  }
}

export class InvalidMnemonicError extends VaultError {
  constructor() {
    super('Invalid secret recovery phrase');
  }
}

export class WeakPasswordError extends VaultError {}

/** The stored vault is malformed or uses unsupported/unsafe parameters. */
export class CorruptVaultError extends VaultError {}

export class KeyringLockedError extends VaultError {
  constructor() {
    super('Wallet is locked');
  }
}

export class UnknownAccountError extends VaultError {
  constructor(address: string) {
    super(`Account not found in this wallet: ${address}`);
  }
}
