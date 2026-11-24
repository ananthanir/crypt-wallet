/** Settings → Networks: add custom networks, use your own RPC for built-ins, remove networks. */
import type { NetworkInfo } from '@ananth-wallet/networks';
import { useState } from 'react';
import type { NetworkFormInput } from '../../shared/messages';
import { useNetworks } from '../../shared/networks-context';
import { Banner, Button, Field, Input, Screen } from '../ui';
import { useAction, useWallet } from '../wallet';

const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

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
        Built-in networks use free public RPCs, which can see your IP address and addresses. You can
        use your own RPC instead.
      </p>
      <ul className="-mx-4 flex flex-col">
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
    <li className="flex flex-col gap-2 border-b border-border px-4 py-2.5 text-sm">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            {n.name}
            {n.testnet && <span className="ml-1.5 text-xs text-warning">testnet</span>}
            {n.custom && <span className="ml-1.5 text-xs text-muted">added</span>}
          </span>
          <span className="block truncate text-xs text-muted">
            Chain {n.chainId} · {n.rpcUrls.map(host).join(', ')}
            {n.rpcOverridden && ' (your RPC)'}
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
  const set = (k: keyof NetworkFormInput) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: k === 'testnet' ? e.target.checked : e.target.value });
  const ready = form.chainId.trim() && form.name.trim() && form.rpcUrl.trim() && form.symbol.trim();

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
        <Field label="RPC URL" hint="https://, or http://localhost for a local node">
          <Input
            value={form.rpcUrl}
            onChange={set('rpcUrl')}
            className="font-mono text-xs"
            spellCheck={false}
            autoComplete="off"
            placeholder="https://…"
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Chain ID">
            <Input
              value={form.chainId}
              onChange={set('chainId')}
              inputMode="numeric"
              placeholder="100"
            />
          </Field>
          <Field label="Currency symbol">
            <Input value={form.symbol} onChange={set('symbol')} placeholder="xDAI" />
          </Field>
        </div>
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
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!form.testnet} onChange={set('testnet')} />
          This is a test network
        </label>
        {error && <Banner tone="danger">{error}</Banner>}
      </Screen>
    </form>
  );
}
