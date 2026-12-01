/**
 * The approval window: shows dapp requests one at a time. Opened by the background,
 * closes itself when the queue is empty.
 */
import { NetworksProvider, useNetwork } from '../shared/networks-context';
import { useCallback, useEffect, useState } from 'react';
import type { Address } from 'viem';
import { shortAddress } from '../shared/format';
import { call, type ApprovalView, type WalletState } from '../shared/messages';
import { FeeEditor } from '../popup/screens/FeeEditor';
import { Unlock } from '../popup/screens/Unlock';
import { Banner, Button, Screen } from '../popup/ui';
import { useAction } from '../popup/wallet';
import { Row, useArmed, useDangerAck, Warnings } from './components';
import { SignMessageScreen, SignTypedDataScreen, TransactionScreen } from './SignScreens';
import { SiteHeader } from './SiteHeader';

const PING_MS = 20_000;

export function ApprovalApp({ onEmpty }: { onEmpty: () => void }) {
  const [state, setState] = useState<WalletState | null>(null);
  const [view, setView] = useState<ApprovalView | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  /** The id of the transaction whose fee is being edited, if any. */
  const [editingFees, setEditingFees] = useState<string | null>(null);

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
    if (!state) return;
    document.documentElement.dataset.motion = state.prefs.motion;
    document.documentElement.dataset.theme = state.prefs.theme;
  }, [state]);

  if (error) {
    return (
      <Screen title="ananth-wallet">
        <Banner tone="danger">{error}</Banner>
      </Screen>
    );
  }
  if (failure) {
    return (
      <Screen
        title="Request failed"
        footer={
          <Button
            className="flex-1"
            onClick={() => {
              setFailure(null);
              void load();
            }}
          >
            Close
          </Button>
        }
      >
        <Banner tone="danger">{failure}</Banner>
        <p className="text-sm text-muted">
          Nothing was sent. The site was told the request failed and can ask again.
        </p>
      </Screen>
    );
  }
  if (!state || view === undefined || view === null) return null;
  if (!state.unlocked) return <Unlock allowReset={false} onUnlocked={() => void load()} />;

  const settle = async (approved: boolean, accounts?: Address[]) => {
    try {
      await call('approval:resolve', { id: view.id, approved, accounts });
    } catch (e) {
      // The request is finished either way; show why it failed instead of silently moving on.
      setFailure(e instanceof Error ? e.message : String(e));
      return;
    }
    await load();
  };

  // The fee page replaces the request, so on return the request is shown afresh: warnings
  // must be acknowledged again, and Confirm waits a moment.
  if (view.type === 'transaction' && editingFees === view.id) {
    return (
      <NetworksProvider value={state.networks}>
        <FeeEditor
          chainId={view.tx.chainId}
          settings={view.tx}
          context={view.tx.fees}
          l1Fee={view.tx.l1Fee}
          onBack={() => setEditingFees(null)}
          onSave={async (fees) => {
            setView(await call('approval:setFees', { id: view.id, fees }));
            setEditingFees(null);
          }}
        />
      </NetworksProvider>
    );
  }

  return (
    <NetworksProvider value={state.networks}>
      {renderView(view, state, settle, () => setEditingFees(view.id))}
    </NetworksProvider>
  );
}

function renderView(
  view: ApprovalView,
  state: WalletState,
  settle: Settle,
  onEditFees: () => void,
) {
  switch (view.type) {
    case 'connect':
      return <Connect key={view.id} view={view} state={state} settle={settle} />;
    case 'switchChain':
      return <SwitchChain key={view.id} view={view} settle={settle} />;
    case 'addChain':
      return <AddChain key={view.id} view={view} settle={settle} />;
    case 'transaction':
      return (
        <TransactionScreen key={view.id} view={view} settle={settle} onEditFees={onEditFees} />
      );
    case 'signMessage':
      return <SignMessageScreen key={view.id} view={view} settle={settle} />;
    case 'signTypedData':
      return <SignTypedDataScreen key={view.id} view={view} settle={settle} />;
  }
}

function AddChain({
  view,
  settle,
}: {
  view: Extract<ApprovalView, { type: 'addChain' }>;
  settle: Settle;
}) {
  const { busy, error, act } = useAction();
  const { canConfirm, checkbox } = useDangerAck(view.warnings);
  const n = view.network;
  return (
    <Screen
      title="Add network"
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
            disabled={busy || !canConfirm}
            onClick={() => void act(() => settle(true))}
          >
            Add and switch
          </Button>
        </>
      }
    >
      <SiteHeader origin={view.origin} />
      <p className="text-sm">
        This site wants to add <strong>{n.name}</strong> to the wallet and switch to it.
      </p>
      <Warnings warnings={view.warnings} />
      <div className="flex flex-col gap-2 rounded-xl border border-border p-3">
        <Row label="Network name">{n.name}</Row>
        {view.knownName && view.knownName !== n.name && (
          <Row label="Name in the wallet's chain list">{view.knownName}</Row>
        )}
        <Row label="Chain ID">{n.chainId}</Row>
        <Row label="Currency">
          {n.nativeCurrency.symbol} ({n.nativeCurrency.decimals} decimals)
        </Row>
        <Row label="RPC URL (checked: it answers for this chain)">
          <code className="break-all font-mono text-xs">{n.rpcUrl}</code>
        </Row>
        {n.explorerUrl && (
          <Row label="Block explorer">
            <code className="break-all font-mono text-xs">{n.explorerUrl}</code>
          </Row>
        )}
      </div>
      <p className="text-xs text-muted">You can remove it later in Settings → Networks.</p>
      {checkbox}
      {error && <Banner tone="danger">{error}</Banner>}
    </Screen>
  );
}

type Settle = (approved: boolean, accounts?: Address[]) => Promise<void>;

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
  const armed = useArmed();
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
            disabled={busy || !armed || picked.length === 0}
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
            className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm"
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
  const armed = useArmed();
  const to = useNetwork(view.chainId);
  const from = useNetwork(view.fromChainId);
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
          <Button
            className="flex-1"
            disabled={busy || !armed}
            onClick={() => void act(() => settle(true))}
          >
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
