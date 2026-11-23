import type { Address } from 'viem';
import type { TxRecord } from '../shared/messages';
import { publicClient } from './rpc';
import { getActivity, sameAddress, saveActivity } from './store';

/** Activity for one account on one chain, refreshing the status of pending transactions. */
export async function getActivityFor(chainId: number, address: Address): Promise<TxRecord[]> {
  const all = await getActivity();
  const mine = all.filter((r) => r.chainId === chainId && sameAddress(r.from, address));
  const pendingTxs = mine.filter((r) => r.status === 'pending');
  if (pendingTxs.length > 0) {
    const client = publicClient(chainId);
    let changed = false;
    await Promise.all(
      pendingTxs.map(async (r) => {
        try {
          const receipt = await client.getTransactionReceipt({ hash: r.hash });
          r.status = receipt.status === 'success' ? 'confirmed' : 'failed';
          changed = true;
        } catch {
          // Not mined yet (or RPC hiccup): stay pending.
        }
      }),
    );
    if (changed) await saveActivity(all); // `mine` entries are the same objects as in `all`
  }
  return mine;
}
