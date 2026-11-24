/**
 * personal_sign messages: show text when it is text, detect blind hash signing,
 * and parse Sign-In with Ethereum (EIP-4361) so a phishing domain is caught.
 */
import { getAddress, hexToBytes, isAddressEqual, isHex, toHex, type Address, type Hex } from 'viem';
import { hasHiddenChars } from './format';
import type { Description, Warning } from './types';

export interface PersonalMessage {
  /** Exactly what gets signed (EIP-191 prefix is added by the signer). */
  raw: Hex;
  /** UTF-8 text if the bytes are readable text, else null. */
  text: string | null;
}

const decoder = new TextDecoder('utf-8', { fatal: true });

export function decodePersonalMessage(input: string): PersonalMessage {
  if (isHex(input)) {
    const bytes = hexToBytes(input);
    let text: string | null;
    try {
      const t = decoder.decode(bytes);
      text = isReadable(t) ? t : null;
    } catch {
      text = null;
    }
    return { raw: input, text };
  }
  // Plain string message (some dapps don't hex-encode).
  return { raw: toHex(input), text: input };
}

function isReadable(t: string): boolean {
  if (t.length === 0) return false;
  for (const ch of t) {
    const c = ch.codePointAt(0)!;
    if (c < 0x20 && ch !== '\n' && ch !== '\r' && ch !== '\t') return false;
    if (c >= 0x7f && c <= 0x9f) return false;
  }
  return true;
}

export interface SiweMessage {
  scheme: string | null;
  domain: string;
  address: Address;
  statement: string | null;
  uri: string | null;
  chainId: number | null;
  nonce: string | null;
  issuedAt: string | null;
  expirationTime: string | null;
}

const SIWE_HEADER =
  /^(?:([a-zA-Z][a-zA-Z0-9+\-.]*):\/\/)?(\S+) wants you to sign in with your Ethereum account:$/;

export function parseSiwe(text: string): SiweMessage | null {
  const lines = text.split('\n');
  const header = SIWE_HEADER.exec(lines[0]?.trim() ?? '');
  if (!header) return null;
  let address: Address;
  try {
    address = getAddress((lines[1] ?? '').trim());
  } catch {
    return null;
  }
  const field = (key: string) => {
    const line = lines.find((l) => l.startsWith(`${key}: `));
    return line ? line.slice(key.length + 2).trim() : null;
  };
  const statementLine = lines[3]?.trim();
  const chain = field('Chain ID');
  return {
    scheme: header[1] ?? null,
    domain: header[2]!,
    address,
    statement: statementLine && !statementLine.includes(': ') ? statementLine : null,
    uri: field('URI'),
    chainId: chain && /^\d+$/.test(chain) ? Number(chain) : null,
    nonce: field('Nonce'),
    issuedAt: field('Issued At'),
    expirationTime: field('Expiration Time'),
  };
}

export function describePersonalMessage(
  msg: PersonalMessage,
  ctx: { origin: string; from: Address; chainId: number },
): Description & { siwe: SiweMessage | null } {
  const warnings: Warning[] = [];
  const siwe = msg.text ? parseSiwe(msg.text) : null;
  if (msg.text && hasHiddenChars(msg.text)) {
    warnings.push({
      level: 'danger',
      message:
        'This message contains hidden or direction-changing characters, so it may not say what it appears to say. They are shown as [U+…] markers.',
    });
  }

  if (siwe) {
    const originHost = new URL(ctx.origin).host;
    if (siwe.domain.toLowerCase() !== originHost.toLowerCase()) {
      warnings.push({
        level: 'danger',
        message: `This sign-in request is for ${siwe.domain}, but the site asking is ${originHost}. Signing could log a scammer into your account on ${siwe.domain}.`,
      });
    }
    if (!isAddressEqual(siwe.address, ctx.from)) {
      warnings.push({
        level: 'warning',
        message: 'The message names a different account than the one signing.',
      });
    }
    if (siwe.chainId !== null && siwe.chainId !== ctx.chainId) {
      warnings.push({
        level: 'info',
        message: `The message is for chain ${siwe.chainId}, not the current network.`,
      });
    }
    return { summary: `Sign in to ${siwe.domain}`, warnings, siwe };
  }

  if (msg.text && /wants you to sign in with your ethereum account/i.test(msg.text)) {
    // Looks like Sign-In with Ethereum but is malformed, so the site check above could not run.
    warnings.push({
      level: 'danger',
      message:
        'This looks like a sign-in request, but it is not in the standard format, so the wallet cannot check which website it is for.',
    });
  }
  if (msg.text === null) {
    const len = (msg.raw.length - 2) / 2;
    warnings.push({
      level: len === 32 ? 'danger' : 'warning',
      message:
        len === 32
          ? 'This looks like a 32-byte hash, not a readable message. Signing it could approve something you cannot see.'
          : 'This message is not readable text. Only sign it if you trust this site.',
    });
  }
  return { summary: 'Sign a message', warnings, siwe: null };
}
