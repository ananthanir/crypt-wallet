/**
 * Selector → candidate signatures. Starter set: every bundled ABI plus common functions.
 * Step 5 replaces the extra list with a generated, ranked database from Sourcify.
 */
import {
  parseAbiItem,
  toFunctionSelector,
  toFunctionSignature,
  type AbiFunction,
  type Hex,
} from 'viem';
import { ABIS, ERC1155_ABI, ERC721_ABI } from './abis';

/** Common functions not covered by the bundled ABIs. Canonical signatures. */
const EXTRA_SIGNATURES = [
  'mint(address,uint256)',
  'mint(uint256)',
  'burn(uint256)',
  'burn(address,uint256)',
  'claim()',
  'claim(address,uint256)',
  'deposit(uint256)',
  'deposit(uint256,address)',
  'withdraw(uint256,address,address)',
  'redeem(uint256,address,address)',
  'stake(uint256)',
  'unstake(uint256)',
  'delegate(address)',
  'register(string,address,uint256,bytes32,address,bytes[],bool,uint16)',
  'setApprovalForAll(address,bool)',
  'safeMint(address,uint256)',
  'multicall(bytes[])',
  'transferOwnership(address)',
  'renounceOwnership()',
];

export interface SignatureEntry {
  signature: string;
  item: AbiFunction;
}

const index = new Map<Hex, SignatureEntry[]>();

function add(item: AbiFunction) {
  const signature = toFunctionSignature(item);
  const selector = toFunctionSelector(item);
  const list = index.get(selector) ?? [];
  if (!list.some((e) => e.signature === signature)) list.push({ signature, item });
  index.set(selector, list);
}

for (const abi of [...Object.values(ABIS), ERC721_ABI, ERC1155_ABI]) {
  for (const item of abi) if (item.type === 'function') add(item);
}
for (const sig of EXTRA_SIGNATURES) add(parseAbiItem(`function ${sig}`) as AbiFunction);

export function lookupSelector(selector: Hex): SignatureEntry[] {
  return index.get(selector.toLowerCase() as Hex) ?? [];
}

export function selectorCount(): number {
  return index.size;
}
