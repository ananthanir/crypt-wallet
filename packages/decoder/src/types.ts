import type { Address, Hex } from 'viem';

/**
 * How much to trust a decode:
 * - verified: the target is a known contract and we have its ABI
 * - standard: matched a token standard function (ERC-20/721/1155) on any contract
 * - guessed: matched only by 4-byte selector from the signature list; could be wrong
 * - none: could not decode
 */
export type Confidence = 'verified' | 'standard' | 'guessed' | 'none';

/** JSON-safe decoded ABI value (bigints as decimal strings). */
export type DecodedValue =
  | { kind: 'address'; type: string; value: Address }
  | { kind: 'number'; type: string; value: string }
  | { kind: 'bool'; type: string; value: boolean }
  | { kind: 'bytes'; type: string; value: Hex }
  | { kind: 'string'; type: string; value: string }
  | { kind: 'array'; type: string; items: DecodedValue[] }
  | { kind: 'tuple'; type: string; fields: DecodedParam[] };

export interface DecodedParam {
  name: string | null;
  type: string;
  value: DecodedValue;
}

export interface DecodedStep {
  /** e.g. "V3_SWAP_EXACT_IN" */
  name: string;
  /** Human label, e.g. "Swap (Uniswap v3, exact input)" */
  label: string;
  params: DecodedParam[] | null;
  allowRevert: boolean;
}

export interface DecodedCall {
  /** Contract the call is sent to. */
  to: Address;
  selector: Hex;
  functionName: string;
  /** Canonical signature, e.g. "transfer(address,uint256)". */
  signature: string;
  params: DecodedParam[];
  confidence: Exclude<Confidence, 'none'>;
  /** Known contract name, if the target is in the bundled list. */
  contractName: string | null;
  /** Other signatures that also decoded cleanly (selector collisions). */
  alternatives: string[];
  /** Inner calls of multicall-style functions. */
  inner?: DecodedCall[];
  /** Commands of a Uniswap Universal Router `execute`. */
  steps?: DecodedStep[];
}

export type DecodeResult =
  | { kind: 'native-transfer' }
  | { kind: 'deploy'; bytecodeSize: number }
  | { kind: 'call'; call: DecodedCall }
  | { kind: 'unknown'; to: Address; selector: Hex | null; dataSize: number };

export type WarningLevel = 'info' | 'warning' | 'danger';

export interface Warning {
  level: WarningLevel;
  message: string;
}

export interface Description {
  /** One plain-language sentence, e.g. "Approve Uniswap to spend unlimited USDC". */
  summary: string;
  warnings: Warning[];
}
