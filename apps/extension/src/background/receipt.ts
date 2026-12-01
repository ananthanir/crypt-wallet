/**
 * What the chain says about one of the wallet's transactions, for the activity details
 * screen: whether it worked, what it cost, and which tokens moved (from its event logs).
 */
import { formatAmount, shortAddress, type Resolver } from '@ananth-wallet/decoder';
import {
  getAddress,
  toEventSelector,
  TransactionNotFoundError,
  TransactionReceiptNotFoundError,
  type Address,
  type Hex,
} from 'viem';
import type { TxDetails, TxTransfer } from '../shared/messages';
import { labelAll } from './resolve';
import { publicClient } from './rpc';

/** A transaction can emit hundreds of transfers (airdrops); only this many are listed. */
const MAX_TRANSFERS = 20;

const TRANSFER = toEventSelector('Transfer(address,address,uint256)');
const TRANSFER_SINGLE = toEventSelector('TransferSingle(address,address,address,uint256,uint256)');

export interface LogTransfer {
  token: Address;
  from: Address;
  to: Address;
  kind: 'erc20' | 'erc721' | 'erc1155';
  /** ERC-20: the amount in base units. NFTs: the token ID. */
  value: bigint;
  /** ERC-1155 only: how many of that ID. */
  quantity: bigint | null;
}

interface Log {
  address: Address;
  topics: readonly Hex[];
  data: Hex;
}

const topicAddress = (topic: Hex) => getAddress(`0x${topic.slice(-40)}`);

/** The token and NFT transfers among a receipt's logs. Other and malformed logs are skipped. */
export function transfersFromLogs(logs: readonly Log[]): LogTransfer[] {
  return logs.flatMap((log): LogTransfer[] => {
    const [event, first, second, third] = log.topics;
    const token = getAddress(log.address);
    if (event === TRANSFER && first && second) {
      const base = { token, from: topicAddress(first), to: topicAddress(second), quantity: null };
      // ERC-20 and ERC-721 share this event; ERC-721 also indexes the third value, the ID.
      if (third) return [{ ...base, kind: 'erc721', value: BigInt(third) }];
      if (log.data.length === 66) return [{ ...base, kind: 'erc20', value: BigInt(log.data) }];
    }
    if (event === TRANSFER_SINGLE && second && third && log.data.length === 130) {
      return [
        {
          token,
          from: topicAddress(second),
          to: topicAddress(third),
          kind: 'erc1155',
          value: BigInt(log.data.slice(0, 66)),
          quantity: BigInt(`0x${log.data.slice(66)}`),
        },
      ];
    }
    return [];
  });
}

/** NFT IDs can be 78 digits long. */
function shortId(id: bigint): string {
  const s = id.toString();
  return s.length > 12 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s;
}

async function describeTransfer(t: LogTransfer, resolver: Resolver): Promise<TxTransfer> {
  const info = await resolver.token(t.token);
  const moved = { token: t.token, from: t.from, to: t.to, copycat: false };
  if (t.kind === 'erc20') {
    if (info?.kind !== 'erc20') {
      return { ...moved, amount: `${t.value} units of ${shortAddress(t.token)}` };
    }
    return {
      ...moved,
      amount: `${formatAmount(t.value, info.decimals)} ${info.symbol}`,
      copycat: !!info.impersonates,
    };
  }
  const name = info?.kind === 'nft' ? info.name : `NFT ${shortAddress(t.token)}`;
  const item = `${name} #${shortId(t.value)}`;
  return { ...moved, amount: t.quantity === null ? item : `${t.quantity} × ${item}` };
}

/** The answer, or null if the node says it has no such transaction or receipt. */
const orNull = <T>(request: Promise<T>): Promise<T | null> =>
  request.catch((e: unknown) => {
    if (e instanceof TransactionNotFoundError || e instanceof TransactionReceiptNotFoundError) {
      return null;
    }
    throw e; // the RPC itself failed: say so, rather than "not found"
  });

export async function getTxDetails(
  chainId: number,
  hash: Hex,
  resolver: Resolver,
  /** Further addresses to find names for. */
  alsoLabel: readonly Address[] = [],
): Promise<TxDetails> {
  const client = publicClient(chainId);
  const [tx, receipt] = await Promise.all([
    orNull(client.getTransaction({ hash })),
    orNull(client.getTransactionReceipt({ hash })),
  ]);

  // The block time and confirmations are extras: failing to get them must not hide the rest.
  const [block, latest] = receipt
    ? await Promise.all([
        client.getBlock({ blockNumber: receipt.blockNumber }).catch(() => null),
        client.getBlockNumber({ cacheTime: 0 }).catch(() => null),
      ])
    : [null, null];

  // viem's OP-stack formatters add l1Fee to receipts on those networks.
  const l1Fee = (receipt as { l1Fee?: bigint | null } | null)?.l1Fee ?? null;
  const gasPrice = receipt ? (receipt.effectiveGasPrice ?? tx?.gasPrice ?? null) : null;
  const fee = receipt && gasPrice !== null ? receipt.gasUsed * gasPrice + (l1Fee ?? 0n) : null;

  const found = receipt ? transfersFromLogs(receipt.logs) : [];
  const transfers = await Promise.all(
    found.slice(0, MAX_TRANSFERS).map((t) => describeTransfer(t, resolver)),
  );

  const to = tx?.to ?? receipt?.to ?? null;
  const deployed = receipt?.contractAddress ?? null;
  const labels = await labelAll(resolver, [
    ...alsoLabel,
    ...(to ? [to] : []),
    ...(deployed ? [deployed] : []),
    ...transfers.flatMap((t) => [t.from, t.to]),
  ]);

  return {
    status: receipt
      ? receipt.status === 'success'
        ? 'confirmed'
        : 'failed'
      : tx
        ? 'pending'
        : 'notFound',
    to: to ? getAddress(to) : null,
    deployed: deployed ? getAddress(deployed) : null,
    nonce: tx?.nonce ?? null,
    gasLimit: tx ? tx.gas.toString() : null,
    blockNumber: receipt ? receipt.blockNumber.toString() : null,
    minedAt: block ? Number(block.timestamp) * 1000 : null,
    confirmations:
      receipt && latest !== null ? Math.max(1, Number(latest - receipt.blockNumber) + 1) : null,
    gasUsed: receipt ? receipt.gasUsed.toString() : null,
    gasPrice: gasPrice?.toString() ?? null,
    fee: fee?.toString() ?? null,
    l1Fee: l1Fee?.toString() ?? null,
    transfers,
    moreTransfers: found.length - transfers.length,
    labels,
  };
}
