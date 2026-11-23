/**
 * The approval window: shows dapp requests one at a time. Opened by the background,
 * closes itself when the queue is empty.
 */
import { getNetwork } from '@ananth-wallet/networks';
import { useCallback, useEffect, useState } from 'react';
import type { Address } from 'viem';
import { shortAddress } from '../shared/format';
import { call, type ApprovalView, type WalletState } from '../shared/messages';
import { Unlock } from '../popup/screens/Unlock';
import { Banner, Button, Screen } from '../popup/ui';
import { useAction } from '../popup/wallet';

const PING_MS = 20_000;

export function ApprovalApp({ onEmpty }: { onEmpty: () => void }) {
  const [state, setState] = useState<WalletState | null>(null);
  const [view, setView] = useState<ApprovalView | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      Promise.all([call('state:get', null), call('approval:next', null)]).then(
        ([s, v]) => {
          setState(s);
          setView(v);
          if (!v) onEmpty();
        },
        (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
      ),
    [onEmpty],
  );

  useEffect(() => {
    void load();
    // Keep the service worker alive while the user decides (MV3 stops idle workers).
    const t = setInterval(() => void call('approval:ping', null).catch(() => {}), PING_MS);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (state) document.documentElement.dataset.motion = state.prefs.motion;
  }, [state]);

  if (error) {
    return (
      <Screen title="ananth-wallet">
        <Banner tone="danger">{error}</Banner>
      </Screen>
    );
  }
  if (!state || view === undefined || view === null) return null;
  if (!state.unlocked) return <Unlock onUnlocked={() => void load()} />;

  const settle = async (approved: boolean, accounts?: Address[]) => {
    await call('approval:resolve', { id: view.id, approved, accounts });
    await load();
  };

  return view.type === 'connect' ? (
    <Connect key={view.id} view={view} state={state} settle={settle} />
  ) : (
    <SwitchChain key={view.id} view={view} settle={settle} />
  );
}

type Settle = (approved: boolean, accounts?: Address[]) => Promise<void>;

/** Show exactly which site is asking. Punycode is shown as-is so look-alike domains stand out. */
function SiteHeader({ origin }: { origin: string }) {
  const url = new URL(origin);
  const insecure = url.protocol !== 'https:' && url.hostname !== 'localhost';
  const idn = url.hostname.split('.').some((label) => label.startsWith('xn--'));
  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-md border border-border bg-surface p-3 text-center">
        <p className="break-all text-base font-semibold">{url.host}</p>
        <p className="break-all text-xs text-muted">{origin}</p>
      </div>
      {insecure && (
        <Banner tone="warning">This site does not use a secure (https) connection.</Banner>
      )}
      {idn && (
        <Banner tone="warning">
          This address uses international characters (xn--). Check it is not a look-alike of a site
          you know.
        </Banner>
      )}
    </div>
  );
}

function Connect({
  view,
  state,
  settle,
}: {
  view: Extract<ApprovalView, { type: 'connect' }>;
  state: WalletState;
  settle: Settle;
}) {
  const [picked, setPicked] = useState<Address[]>(() => [
    state.prefs.selectedAddress ?? state.accounts[0]!.address,
  ]);
  const { busy, error, act } = useAction();
  const toggle = (a: Address) =>
    setPicked((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]));

  return (
    <Screen
      title="Connect request"
      footer={
        <>
          <Button
            variant="secondary"
            className="flex-1"
            disabled={busy}
            onClick={() => void act(() => settle(false))}
          >
            Cancel
          </Button>
          <Button
            className="flex-1"
            disabled={busy || picked.length === 0}
            onClick={() => void act(() => settle(true, picked))}
          >
            Connect
          </Button>
        </>
      }
    >
      <SiteHeader origin={view.origin} />
      <p className="text-sm">This site wants to connect. If you allow it, it can:</p>
      <ul className="list-disc pl-5 text-sm text-muted">
        <li>see the addresses and balances of the accounts you select</li>
        <li>ask you to approve transactions and signatures (you decide each time)</li>
      </ul>
      <p className="text-sm">It cannot move funds without your approval.</p>

      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-medium">Accounts to share</legend>
        {state.accounts.map((a) => (
          <label
            key={a.address}
            className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
          >
            <input
              type="checkbox"
              checked={picked.includes(a.address)}
              onChange={() => toggle(a.address)}
            />
            <span className="flex-1">{a.name}</span>
            <span className="font-mono text-xs text-muted">{shortAddress(a.address)}</span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted">
        Only connect to sites you trust. You can disconnect any time in Settings.
      </p>
      {error && <Banner tone="danger">{error}</Banner>}
    </Screen>
  );
}

function SwitchChain({
  view,
  settle,
}: {
  view: Extract<ApprovalView, { type: 'switchChain' }>;
  settle: Settle;
}) {
  const { busy, error, act } = useAction();
  const to = getNetwork(view.chainId);
  const from = getNetwork(view.fromChainId);
  return (
    <Screen
      title="Switch network"
      footer={
        <>
          <Button
            variant="secondary"
            className="flex-1"
            disabled={busy}
            onClick={() => void act(() => settle(false))}
          >
            Cancel
          </Button>
          <Button className="flex-1" disabled={busy} onClick={() => void act(() => settle(true))}>
            Switch
          </Button>
        </>
      }
    >
      <SiteHeader origin={view.origin} />
      <p className="text-sm">
        This site wants to switch the wallet from <strong>{from.name}</strong> to{' '}
        <strong>{to.name}</strong>.
      </p>
      {to.testnet && <Banner tone="info">{to.name} is a testnet.</Banner>}
      <p className="text-xs text-muted">
        This changes the network for the whole wallet, not just this site.
      </p>
      {error && <Banner tone="danger">{error}</Banner>}
    </Screen>
  );
}
