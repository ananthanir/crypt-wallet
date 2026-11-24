import type { Address, Hex } from 'viem';
import type { TxRecord } from '../shared/messages';
import { publicClient } from './rpc';
import { getActivity, sameAddress, updateActivity } from './store';

/** Activity for one account on one chain, refreshing the status of pending transactions. */
export async function getActivityFor(chainId: number, address: Address): Promise<TxRecord[]> {
  const mine = (await getActivity()).filter(
    (r) => r.chainId === chainId && sameAddress(r.from, address),
  );
  const pending = mine.filter((r) => r.status === 'pending');
  if (pending.length === 0) return mine;

  const client = publicClient(chainId);
  const settled = new Map<Hex, TxRecord['status']>();
  await Promise.all(
    pending.map(async (r) => {
      try {
        const receipt = await client.getTransactionReceipt({ hash: r.hash });
        settled.set(r.hash, receipt.status === 'success' ? 'confirmed' : 'failed');
      } catch {
        // Not mined yet (or RPC hiccup): stay pending.
      }
    }),
  );
  if (settled.size === 0) return mine;

  // Re-read inside the update: records may have been added while the receipts were fetched.
  const settle = (r: TxRecord): TxRecord =>
    r.chainId === chainId && settled.has(r.hash) ? { ...r, status: settled.get(r.hash)! } : r;
  await updateActivity((all) => all.map(settle));
  return mine.map(settle);
}
