/** Settings → Networks: add custom networks, use your own RPC for built-ins, remove networks. */
import type { NetworkInfo } from '@ananth-wallet/networks';
import { Fragment, useState } from 'react';
import type { NetworkFormInput } from '../../shared/messages';
import { useNetworks } from '../../shared/networks-context';
import { Banner, Button, CheckBox, Field, Input, Screen, TestnetBadge } from '../ui';
import { useAction, useWallet } from '../wallet';
import { useChainIdDetection } from './useChainIdDetection';

/** A URL as shown in a row: without the https:// every one of them starts with. Hover for all of it. */
const shown = (url: string) => url.replace(/^https:\/\//, '');

export function ManageNetworks({ onBack }: { onBack: () => void }) {
  const networks = useNetworks();
  const [adding, setAdding] = useState(false);
  if (adding) return <AddNetwork onDone={() => setAdding(false)} />;
  return (
    <Screen
      title="Networks"
      onBack={onBack}
      footer={
        <Button variant="secondary" className="flex-1" onClick={() => setAdding(true)}>
          + Add a network
        </Button>
      }
    >
      <p className="text-xs text-muted">
        Built-in networks use free public RPCs, tried in order, which can see your IP address and
        addresses. You can use your own RPC instead.
      </p>
      <ul className="flex flex-col gap-2">
        {networks.map((n) => (
          <NetworkRow key={n.chainId} n={n} />
        ))}
      </ul>
    </Screen>
  );
}

function NetworkRow({ n }: { n: NetworkInfo }) {
  const { run } = useWallet();
  const [editing, setEditing] = useState(false);
  const [rpc, setRpc] = useState('');
  const { busy, error, act } = useAction();

  return (
    <li className="flex flex-col gap-1.5 rounded-xl bg-bg px-4 py-2.5 text-sm">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            {n.name}
            {n.testnet && <TestnetBadge className="ml-2" />}
            {n.custom && <span className="ml-1.5 text-xs text-muted">added</span>}
          </span>
          <span className="block text-xs text-muted">
            Chain {n.chainId} · {n.nativeCurrency.symbol}
          </span>
        </span>
        {n.custom ? (
          <Button
            variant="secondary"
            className="h-7 text-xs"
            disabled={busy}
            onClick={() => void act(() => run('network:remove', { chainId: n.chainId }))}
          >
            Remove
          </Button>
        ) : (
          <Button variant="secondary" className="h-7 text-xs" onClick={() => setEditing(!editing)}>
            Custom RPC
          </Button>
        )}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        {n.rpcUrls.map((u, i) => (
          <Fragment key={u}>
            <dt className="text-muted">
              {n.rpcOverridden ? 'Your RPC' : n.rpcUrls.length > 1 ? `RPC ${i + 1}` : 'RPC'}
            </dt>
            <dd className="break-all font-mono" title={u}>
              {shown(u)}
            </dd>
          </Fragment>
        ))}
        {n.explorerUrl && (
          <>
            <dt className="text-muted">Explorer</dt>
            <dd className="break-all font-mono" title={n.explorerUrl}>
              {shown(n.explorerUrl)}
            </dd>
          </>
        )}
      </dl>
      {editing && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await run('network:setRpc', { chainId: n.chainId, rpcUrl: rpc });
              setEditing(false);
              setRpc('');
            });
          }}
        >
          <Input
            placeholder="https://…"
            className="font-mono text-xs"
            autoComplete="off"
            spellCheck={false}
            value={rpc}
            onChange={(e) => setRpc(e.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" className="h-7 text-xs" disabled={busy || !rpc.trim()}>
              {busy ? 'Checking…' : 'Check and use'}
            </Button>
            {n.rpcOverridden && (
              <Button
                variant="ghost"
                className="h-7 text-xs"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await run('network:setRpc', { chainId: n.chainId, rpcUrl: null });
                    setEditing(false);
                  })
                }
              >
                Use defaults
              </Button>
            )}
          </div>
          <p className="text-xs text-muted">
            Only this RPC will be used for {n.name}. The wallet checks that it answers for chain{' '}
            {n.chainId} first. The RPC must allow browser (CORS) requests; most providers such as
            Alchemy and Infura do.
          </p>
        </form>
      )}
      {error && <Banner tone="danger">{error}</Banner>}
    </li>
  );
}

function AddNetwork({ onDone }: { onDone: () => void }) {
  const { run } = useWallet();
  const [form, setForm] = useState<NetworkFormInput>({
    chainId: '',
    name: '',
    rpcUrl: '',
    symbol: '',
    decimals: '18',
    explorerUrl: '',
    testnet: false,
  });
  const { busy, error, act } = useAction();
  const set =
    (k: 'name' | 'chainId' | 'symbol' | 'decimals' | 'explorerUrl') =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const { value } = e.target;
      setForm((f) => ({ ...f, [k]: value }));
    };

  const networks = useNetworks();
  const { detection, detect, reset } = useChainIdDetection((chainId) =>
    setForm((f) => ({ ...f, chainId })),
  );
  const checking = detection.status === 'checking';
  const typedChainId = Number(form.chainId.trim() || NaN);
  /** True while the Chain ID box still agrees with what the RPC answered. */
  const matchesRpc = detection.status === 'found' && typedChainId === Number(detection.chainId);
  const mismatch = detection.status === 'found' && form.chainId.trim() !== '' && !matchesRpc;
  const existing = networks.find((n) => n.chainId === typedChainId);
  const builtIn = existing && !existing.custom ? existing : null;

  const changeRpcUrl = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rpcUrl = e.target.value;
    // A chain ID read from the old URL says nothing about the new one.
    setForm((f) => ({ ...f, rpcUrl, chainId: matchesRpc ? '' : f.chainId }));
    reset();
    // A pasted or dropped URL is complete, so ask straight away.
    const { inputType } = e.nativeEvent as InputEvent;
    if (inputType === 'insertFromPaste' || inputType === 'insertFromDrop') void detect(rpcUrl);
  };

  const ready =
    !checking &&
    !mismatch &&
    !builtIn &&
    form.chainId.trim() &&
    form.name.trim() &&
    form.rpcUrl.trim() &&
    form.symbol.trim();

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        void act(async () => {
          await run('network:add', form);
          onDone();
        });
      }}
    >
      <Screen
        title="Add a network"
        onBack={onDone}
        footer={
          <Button type="submit" className="flex-1" disabled={busy || !ready}>
            {busy ? 'Checking RPC…' : 'Add network'}
          </Button>
        }
      >
        <Banner tone="warning">
          Only add networks and RPCs you trust. Whoever runs the RPC can see your addresses and
          could show false balances.
        </Banner>
        <Field label="Network name">
          <Input value={form.name} onChange={set('name')} autoFocus placeholder="Gnosis" />
        </Field>
        <Field
          label="RPC URL"
          hint={
            checking
              ? 'Asking the RPC for its chain ID…'
              : 'https://, or http://localhost for a local node'
          }
          error={detection.status === 'failed' ? detection.message : null}
        >
          <Input
            value={form.rpcUrl}
            onChange={changeRpcUrl}
            onBlur={(e) => void detect(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || form.chainId.trim()) return;
              e.preventDefault();
              void detect(form.rpcUrl);
            }}
            className="font-mono text-xs"
            spellCheck={false}
            autoComplete="off"
            placeholder="https://…"
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field
            label="Chain ID"
            hint={
              checking
                ? 'Reading…'
                : matchesRpc
                  ? 'Read from the RPC'
                  : form.chainId
                    ? undefined
                    : 'Fills in from the RPC'
            }
            error={mismatch ? `The RPC is chain ${detection.chainId}` : null}
          >
            <Input
              value={form.chainId}
              onChange={set('chainId')}
              inputMode="numeric"
              placeholder={checking ? '…' : 'Auto'}
            />
          </Field>
          <Field label="Currency symbol">
            <Input value={form.symbol} onChange={set('symbol')} placeholder="xDAI" />
          </Field>
        </div>
        {builtIn && (
          <Banner tone="warning">
            Chain {builtIn.chainId} is already built in as {builtIn.name}. To use this RPC for it,
            go back and choose “Custom RPC” on {builtIn.name}.
          </Banner>
        )}
        {existing?.custom && (
          <Banner tone="info">
            You already added chain {existing.chainId} as {existing.name}. Adding it again replaces
            it.
          </Banner>
        )}
        <Field label="Currency decimals">
          <Input value={form.decimals} onChange={set('decimals')} inputMode="numeric" />
        </Field>
        <Field label="Block explorer URL (optional)">
          <Input
            value={form.explorerUrl}
            onChange={set('explorerUrl')}
            className="font-mono text-xs"
            spellCheck={false}
            placeholder="https://…"
          />
        </Field>
        <CheckBox
          checked={!!form.testnet}
          onChange={(testnet) => setForm((f) => ({ ...f, testnet }))}
        >
          This is a test network
          <span className="block text-muted">
            Its coins have no real value. The wallet labels it as a testnet.
          </span>
        </CheckBox>
        {error && <Banner tone="danger">{error}</Banner>}
      </Screen>
    </form>
  );
}
