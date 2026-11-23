import { useEffect, useState } from 'react';
import { sendToBackground, type WalletState } from '../shared/messages';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; state: WalletState }
  | { status: 'error'; message: string };

/** Step 1 placeholder: proves popup ↔ background messaging works. Real screens come in step 2. */
export function App() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });

  useEffect(() => {
    sendToBackground<WalletState>({ type: 'wallet:getState' }).then(
      (state) => setLoad({ status: 'ready', state }),
      (e: unknown) =>
        setLoad({ status: 'error', message: e instanceof Error ? e.message : String(e) }),
    );
  }, []);

  return (
    <main className="flex h-full flex-col gap-4 p-4">
      <header className="flex items-center justify-between border-b border-border pb-3">
        <h1 className="text-base font-semibold">ananth-wallet</h1>
        <span className="rounded bg-surface px-2 py-0.5 text-xs text-muted">Ethereum</span>
      </header>

      {load.status === 'loading' && <p className="text-sm text-muted">Loading…</p>}
      {load.status === 'error' && (
        <p className="text-sm text-danger">Background unavailable: {load.message}</p>
      )}
      {load.status === 'ready' && (
        <section className="rounded border border-border bg-surface p-3 text-sm">
          <p>Wallet: {load.state.initialized ? 'created' : 'not set up yet'}</p>
          <p className="text-muted">{load.state.unlocked ? 'Unlocked' : 'Locked'}</p>
        </section>
      )}
    </main>
  );
}
