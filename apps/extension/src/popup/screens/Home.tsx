import { impersonatedToken, type Token } from '@ananth-wallet/networks';
import { useNetwork, useNetworks } from '../../shared/networks-context';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { formatAmount, shortAddress } from '../../shared/format';
import type { AccountInfo, Asset, TxRecord } from '../../shared/messages';
import { Banner, Button, CopyButton, Input, Placeholder, Screen, TestnetBadge } from '../ui';
import { isExpandedView, openExpandedView } from '../../shared/expanded';
import { useAction, useLoader, useWallet } from '../wallet';
import { ActivityDetails } from './ActivityDetails';
import { AddToken } from './AddToken';
import { activityTitle, formatTime, shortTime, StatusIcon, TX_STATUS } from './tx-status';
import { ManageNetworks } from './ManageNetworks';
import { Receive } from './Receive';
import { RefreshButton } from './RefreshButton';
import { Send } from './Send';
import { Settings } from './Settings';
import { TokenDetails } from './TokenDetails';

type View =
  | { name: 'main' }
  | { name: 'send'; asset: Asset }
  | { name: 'token'; token: Token; balance: string | null }
  | { name: 'transaction'; record: TxRecord }
  | { name: 'receive' }
  | { name: 'settings' }
  | { name: 'addToken' }
  | { name: 'accounts' }
  | { name: 'networks' }
  | { name: 'manageNetworks' };

const REFRESH_MS = 20_000;

/** Load something again; resolves to whether it worked. */
type Reload = () => Promise<boolean>;

type Tab = 'tokens' | 'activity';

export function Home() {
  const [view, setView] = useState<View>({ name: 'main' });
  // Kept here so that coming back from a transaction returns to the Activity tab.
  const [tab, setTab] = useState<Tab>('tokens');
  const back = () => setView({ name: 'main' });

  switch (view.name) {
    case 'transaction':
      return <ActivityDetails record={view.record} onBack={back} />;
    case 'send':
      return <Send initialAsset={view.asset} onDone={back} />;
    case 'token':
      return (
        <TokenDetails
          token={view.token}
          balance={view.balance}
          onBack={back}
          onSend={() =>
            setView({ name: 'send', asset: { kind: 'erc20', address: view.token.address } })
          }
        />
      );
    case 'receive':
      return <Receive onBack={back} />;
    case 'settings':
      return <Settings onBack={back} />;
    case 'addToken':
      return <AddToken onBack={back} />;
    case 'accounts':
      return <Accounts onBack={back} />;
    case 'networks':
      return <Networks onBack={back} onManage={() => setView({ name: 'manageNetworks' })} />;
    case 'manageNetworks':
      return <ManageNetworks onBack={() => setView({ name: 'networks' })} />;
    case 'main':
      return <Main go={setView} tab={tab} setTab={setTab} />;
  }
}

function useSelected(): { account: AccountInfo; chainId: number } {
  const { state } = useWallet();
  const account =
    state.accounts.find((a) => a.address === state.prefs.selectedAddress) ?? state.accounts[0]!;
  return { account, chainId: state.prefs.chainId };
}

function Main({
  go,
  tab,
  setTab,
}: {
  go: (v: View) => void;
  tab: Tab;
  setTab: (tab: Tab) => void;
}) {
  const { run } = useWallet();
  const { account, chainId } = useSelected();
  const net = useNetwork(chainId);

  const balances = useLoader(
    () => run('balances:get', { chainId, address: account.address }),
    `${chainId}:${account.address}`,
  );
  const { reload } = balances;
  useEffect(() => {
    const t = setInterval(() => void reload(), REFRESH_MS);
    return () => clearInterval(t);
  }, [reload]);

  // Set by the Activity tab while it is open (it loads afresh whenever it is opened).
  const activityReload = useRef<Reload | null>(null);
  /** Fetch everything shown for this network and account again. True if it all loaded. */
  const refresh = async () => {
    const results = await Promise.all([reload(), activityReload.current?.() ?? true]);
    return results.every(Boolean);
  };

  const b = balances.data;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 shrink-0 items-center gap-1 border-b border-border px-3">
        <Button
          variant="ghost"
          className="h-12 min-w-0 flex-col items-start justify-center gap-0 px-2"
          onClick={() => go({ name: 'accounts' })}
        >
          <span className="max-w-full truncate text-sm font-semibold text-fg">{account.name}</span>
          <span className="font-mono text-[11px]">{shortAddress(account.address)}</span>
        </Button>
        <span className="flex-1" />
        {/* Keyed by network and account, so its tick never carries over to another one. */}
        <RefreshButton key={`${chainId}:${account.address}`} onRefresh={refresh} />
        <Button
          variant="secondary"
          className="h-9 min-w-0 max-w-[140px] px-3 text-xs"
          title={net.name}
          onClick={() => go({ name: 'networks' })}
        >
          <span className="truncate">{net.name}</span>
        </Button>
        {!isExpandedView() && (
          <Button
            variant="ghost"
            className="h-9 w-9 shrink-0 px-0"
            aria-label="Open in a tab"
            title="Open in a tab"
            onClick={() => void openExpandedView().then(() => window.close())}
          >
            ⤢
          </Button>
        )}
        <Button
          variant="ghost"
          className="h-9 w-9 shrink-0 px-0"
          aria-label="Settings"
          onClick={() => go({ name: 'settings' })}
        >
          ⚙
        </Button>
      </header>

      <section className="flex flex-col items-center gap-3 border-b border-border px-4 py-5">
        <div className="text-center">
          {b ? (
            <p className="text-2xl font-semibold tabular-nums">
              {formatAmount(BigInt(b.native), net.nativeCurrency.decimals)}{' '}
              <span className="text-muted">{net.nativeCurrency.symbol}</span>
            </p>
          ) : balances.error ? (
            <p className="text-sm text-danger">Could not load balance</p>
          ) : (
            <Placeholder className="h-8 w-36" />
          )}
          {net.testnet && <TestnetBadge className="mt-2">Testnet: no real value</TestnetBadge>}
        </div>
        <div className="flex gap-2">
          <Button className="w-28" onClick={() => go({ name: 'send', asset: { kind: 'native' } })}>
            Send
          </Button>
          <Button variant="secondary" className="w-28" onClick={() => go({ name: 'receive' })}>
            Receive
          </Button>
        </div>
      </section>

      <nav className="flex shrink-0 border-b border-border text-sm" role="tablist">
        {(['tokens', 'activity'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`flex-1 py-3 capitalize transition-colors duration-fast ${
              tab === t ? 'border-b-2 border-fg font-medium' : 'text-muted hover:text-fg'
            }`}
          >
            {t}
          </button>
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'tokens' ? (
          <div className="flex flex-col gap-2 p-4">
            {balances.error && (
              <div className="p-3">
                <Banner tone="danger">{balances.error}</Banner>
              </div>
            )}
            {b?.tokens.map(({ token, balance }) => (
              <button
                key={token.address}
                onClick={() => go({ name: 'token', token, balance })}
                className="flex items-center justify-between rounded-xl bg-bg px-4 py-3 text-left transition-colors duration-fast hover:bg-surface-2"
              >
                <span className="flex flex-col">
                  <span className="text-[15px] font-medium">
                    {token.symbol}
                    {impersonatedToken(chainId, token.address, token.symbol) && (
                      <span
                        className="ml-1.5 text-xs font-normal text-warning"
                        title="Uses a well-known token's name but is not the verified token. It may be a copycat."
                      >
                        not verified
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-muted">{token.name}</span>
                </span>
                <span className={`text-sm tabular-nums ${balance === '0' ? 'text-muted' : ''}`}>
                  {balance === null ? '—' : formatAmount(BigInt(balance), token.decimals)}
                </span>
              </button>
            ))}
            {!b && !balances.error && (
              <div className="flex flex-col gap-2 p-4">
                <Placeholder className="h-6 w-full" />
                <Placeholder className="h-6 w-full" />
              </div>
            )}
            <div className="p-3">
              <Button variant="ghost" className="w-full" onClick={() => go({ name: 'addToken' })}>
                + Add token
              </Button>
            </div>
          </div>
        ) : (
          <Activity
            chainId={chainId}
            address={account.address}
            reloadRef={activityReload}
            onOpen={(record) => go({ name: 'transaction', record })}
          />
        )}
      </div>
    </div>
  );
}

function Activity({
  chainId,
  address,
  reloadRef,
  onOpen,
}: {
  chainId: number;
  address: AccountInfo['address'];
  /** Filled in while this tab is open, so the header's refresh button can reload it. */
  reloadRef: RefObject<Reload | null>;
  onOpen: (record: TxRecord) => void;
}) {
  const { run } = useWallet();
  const activity = useLoader(
    () => run('activity:get', { chainId, address }),
    `${chainId}:${address}`,
  );
  const { reload, data } = activity;
  useEffect(() => {
    reloadRef.current = reload;
    return () => {
      reloadRef.current = null;
    };
  }, [reload, reloadRef]);
  const hasPending = data?.some((r) => r.status === 'pending');
  useEffect(() => {
    if (!hasPending) return;
    const t = setInterval(() => void reload(), 6_000);
    return () => clearInterval(t);
  }, [hasPending, reload]);

  if (activity.error)
    return (
      <div className="p-3">
        <Banner tone="danger">{activity.error}</Banner>
      </div>
    );
  if (!data) return null;
  if (data.length === 0) {
    return (
      <p className="p-4 text-center text-sm text-muted">
        No transactions sent from this wallet yet.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-2 p-4">
      {data.map((r) => (
        <ActivityRow key={r.hash} r={r} onOpen={() => onOpen(r)} />
      ))}
    </ul>
  );
}

/** One transaction; selecting it shows its receipt. */
function ActivityRow({ r, onOpen }: { r: TxRecord; onOpen: () => void }) {
  const status = TX_STATUS[r.status];
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-xl bg-bg px-3 py-3 text-left text-sm transition-colors duration-fast hover:bg-surface-2"
      >
        <StatusIcon status={r.status} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="line-clamp-2" title={r.summary}>
            {activityTitle(r)}
          </span>
          <span className="truncate text-xs text-muted">
            {r.origin ? (
              <>via {new URL(r.origin).host}</>
            ) : (
              <>
                to <span className="font-mono">{shortAddress(r.recipient)}</span>
              </>
            )}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end text-xs">
          <span className={status.text}>{status.label}</span>
          <span className="text-muted" title={formatTime(r.createdAt)}>
            {shortTime(r.createdAt)}
          </span>
        </span>
      </button>
    </li>
  );
}

function Accounts({ onBack }: { onBack: () => void }) {
  const { state, run } = useWallet();
  const { busy, error, act } = useAction();
  return (
    <Screen
      title="Accounts"
      onBack={onBack}
      footer={
        <Button
          variant="secondary"
          className="flex-1"
          disabled={busy}
          onClick={() => void act(() => run('account:add', null))}
        >
          + Add account
        </Button>
      }
    >
      {error && <Banner tone="danger">{error}</Banner>}
      <ul className="flex flex-col gap-2">
        {state.accounts.map((a) => {
          const selected = a.address === state.prefs.selectedAddress;
          return (
            <li key={a.address} className="flex items-center gap-2 rounded-xl bg-bg px-4 py-3">
              <button
                className="flex min-w-0 flex-1 flex-col text-left"
                onClick={() =>
                  void act(async () => {
                    await run('account:select', { address: a.address });
                    onBack();
                  })
                }
              >
                <span className="text-sm font-medium">
                  {a.name} {selected && <span className="text-xs text-accent">· selected</span>}
                </span>
                <span className="font-mono text-xs text-muted">{shortAddress(a.address)}</span>
              </button>
              <RenameButton address={a.address} name={a.name} />
              <CopyButton text={a.address} />
            </li>
          );
        })}
      </ul>
    </Screen>
  );
}

function RenameButton({ address, name }: { address: AccountInfo['address']; name: string }) {
  const { run } = useWallet();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const { busy, error, act } = useAction();
  if (!editing) {
    return (
      <Button
        variant="ghost"
        className="h-8 px-2 text-xs"
        aria-label={`Rename ${name}`}
        onClick={() => {
          setValue(name);
          setEditing(true);
        }}
      >
        Rename
      </Button>
    );
  }
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        void act(async () => {
          await run('account:rename', { address, name: value });
          setEditing(false);
        });
      }}
    >
      <Input
        autoFocus
        maxLength={24}
        className="h-8 w-28 text-xs"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label="Account name"
        title={error ?? undefined}
      />
      <Button type="submit" className="h-8 px-2 text-xs" disabled={busy}>
        Save
      </Button>
    </form>
  );
}

function Networks({ onBack, onManage }: { onBack: () => void; onManage: () => void }) {
  const { state, run } = useWallet();
  const { error, act } = useAction();
  const list = useNetworks().filter((n) => n.custom || state.prefs.showTestnets || !n.testnet);
  return (
    <Screen title="Network" onBack={onBack}>
      {error && <Banner tone="danger">{error}</Banner>}
      <ul className="flex flex-col gap-2">
        {list.map((n) => (
          <li key={n.chainId}>
            <button
              className="flex w-full items-center justify-between rounded-xl bg-bg px-4 py-3 text-left text-sm transition-colors duration-fast hover:bg-surface-2"
              onClick={() =>
                void act(async () => {
                  await run('network:select', { chainId: n.chainId });
                  onBack();
                })
              }
            >
              <span>
                {n.name}
                {n.testnet && <TestnetBadge className="ml-2" />}
              </span>
              {n.chainId === state.prefs.chainId && (
                <span className="text-xs text-accent">selected</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {!state.prefs.showTestnets && (
        <p className="pt-4 text-xs text-muted">Testnets can be shown in Settings.</p>
      )}
      <Button variant="ghost" className="mt-2 self-start" onClick={onManage}>
        Add or manage networks…
      </Button>
    </Screen>
  );
}
