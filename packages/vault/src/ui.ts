/**
 * The parts of the vault that UI pages need, to check what the user types: the recovery phrase
 * rules and the password length. Imported as `@ananth-wallet/vault/ui`, so pages don't load the
 * keyring, key derivation and encryption code (only the background uses those).
 */
export { isValidMnemonic, normalizeMnemonic, unknownWords } from './mnemonic.js';

export const MIN_PASSWORD_LENGTH = 8;
