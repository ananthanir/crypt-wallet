import {
  generateMnemonic as scureGenerate,
  mnemonicToSeed as scureToSeed,
  validateMnemonic as scureValidate,
} from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { InvalidMnemonicError } from './errors.js';

export type MnemonicLength = 12 | 24;

/** Generate a new BIP-39 English mnemonic. 12 words = 128 bits, 24 words = 256 bits of entropy. */
export function generateMnemonic(words: MnemonicLength = 12): string {
  return scureGenerate(wordlist, words === 24 ? 256 : 128);
}

/** Normalize user input: trim, lowercase, collapse any whitespace (incl. newlines) to single spaces. */
export function normalizeMnemonic(input: string): string {
  return input.trim().toLowerCase().split(/\s+/).join(' ');
}

/** Validates word count, wordlist membership and the BIP-39 checksum. */
export function isValidMnemonic(input: string): boolean {
  const m = normalizeMnemonic(input);
  const count = m.split(' ').length;
  if (![12, 15, 18, 21, 24].includes(count)) return false;
  return scureValidate(m, wordlist);
}

export function assertValidMnemonic(input: string): string {
  const m = normalizeMnemonic(input);
  if (!isValidMnemonic(m)) throw new InvalidMnemonicError();
  return m;
}

/** Words from the input that are not in the BIP-39 English wordlist (for import-form hints). */
export function unknownWords(input: string): string[] {
  const set = new Set(wordlist);
  return normalizeMnemonic(input)
    .split(' ')
    .filter((w) => w.length > 0 && !set.has(w));
}

export async function mnemonicToSeed(mnemonic: string): Promise<Uint8Array> {
  return scureToSeed(assertValidMnemonic(mnemonic));
}
