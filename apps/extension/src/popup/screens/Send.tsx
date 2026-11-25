import { explorerLink } from '@ananth-wallet/networks';
import { useNetwork } from '../../shared/networks-context';
import { useState } from 'react';
import { formatUnits, type Hex } from 'viem';
import { formatAmount, formatExact } from '../../shared/format';
import type { Asset, PreparedTx } from '../../shared/messages';
import { Banner, Button, Field, FullAddress, Input, Screen } from '../ui';
import { useAction, useLoader, useWallet } from '../wallet';

type Step =
  | { name: 'form' }
  | { name: 'review'; tx: PreparedTx }
  | { name: 'sent'; hash: Hex; chainId: number };

const assetKey = (a: Asset) => (a.kind === 'native' ? 'native' : a.address);

export function Send({ initialAsset, onDone }: { initialAsset: Asset; onDone: () => void }) {
  const { state, run } = useWallet();
  const chainId = state.prefs.chainId;
  const from = state.prefs.selectedAddress ?? state.accounts[0]!.address;
  const net = useNetwork(chainId);

  const [step, setStep] = useState<Step>({ name: 'form' });
  const [asset, setAsset] = useState<Asset>(initialAsset);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [max, setMax] = useState(false);
  const { busy, error, setError, act } = useAction();

  const balances = useLoader(
    () => run('balances:get', { chainId, address: from }),
    `${chainId}:${from}`,
  );

  const options = [
    {
      key: 'native',
      asset: { kind: 'native' } as Asset,
      symbol: net.nativeCurrency.symbol,
      decimals: net.nativeCurrency.decimals,
      balance: balances.data ? BigInt(balances.data.native) : null,
    },
    ...(balances.data?.tokens ?? []).map((t) => ({
      key: t.token.address,
      asset: { kind: 'erc20', address: t.token.address } as Asset,
      symbol: t.token.symbol,
      decimals: t.token.decimals,
      balance: t.balance === null ? null : BigInt(t.balance),
    })),
  ];
  const selected = options.find((o) => o.key === assetKey(asset)) ?? options[0]!;

  if (step.name === 'sent') {
    const url = explorerLink(net.explorerUrl, 'tx', step.hash);
    return (
      <Screen
        title="Sent"
        footer={
          <Button className="flex-1" onClick={onDone}>
            Done
          </Button>
        }
      >
        <Banner tone="ok">
          Transaction submitted. It will show as confirmed in Activity once included in a block.
        </Banner>
        <Field label="Transaction hash">
          <code className="break-all font-mono text-xs">{step.hash}</code>
        </Field>
        {url && (
          <a
            className="text-sm text-accent hover:underline"
            href={url}
            target="_blank"
            rel="noreferrer noopener"
          >
            View in block explorer
          </a>
        )}
      </Screen>
    );
  }

  if (step.name === 'review') {
    return (
      <Review
        tx={step.tx}
        busy={busy}
        error={error}
        onReject={() => {
          void run('tx:discard', { id: step.tx.id });
          setError(null);
          setStep({ name: 'form' });
        }}
        onConfirm={() =>
          void act(async () => {
            const { hash } = await run('tx:confirm', { id: step.tx.id });
            setStep({ name: 'sent', hash, chainId: step.tx.chainId });
          })
        }
      />
    );
  }

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        void act(async () => {
          const tx = await run('tx:prepare', { chainId, from, to, asset, amount, max });
          setStep({ name: 'review', tx });
        });
      }}
    >
      <Screen
        title={`Send on ${net.name}`}
        onBack={onDone}
        footer={
          <Button
            type="submit"
            className="flex-1"
            disabled={busy || !to.trim() || (!max && !amount.trim())}
          >
            {busy ? 'Checking…' : 'Review'}
          </Button>
        }
      >
        <Field label="Asset">
          <select
            className="h-11 rounded-xl border border-border bg-bg px-3 text-sm"
            value={selected.key}
            onChange={(e) => {
              const o = options.find((x) => x.key === e.target.value);
              if (o) {
                setAsset(o.asset);
                setMax(false);
                setAmount('');
              }
            }}
          >
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.symbol}
                {o.balance !== null ? ` (${formatAmount(o.balance, o.decimals)})` : ''}
              </option>
            ))}
          </select>
        </Field>

        <Field label="To" hint="Paste the full 0x address">
          <Input
            autoFocus
            spellCheck={false}
            autoComplete="off"
            placeholder="0x…"
            className="font-mono text-xs"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>

        <Field
          label="Amount"
          hint={
            selected.balance !== null
              ? `Available: ${formatAmount(selected.balance, selected.decimals)} ${selected.symbol}`
              : undefined
          }
        >
          <div className="flex gap-2">
            <Input
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.0"
              className="flex-1 tabular-nums"
              value={max ? 'Max' : amount}
              disabled={max}
              onChange={(e) => setAmount(e.target.value)}
            />
            <Button variant={max ? 'primary' : 'secondary'} onClick={() => setMax(!max)}>
              Max
            </Button>
          </div>
        </Field>
        {max && asset.kind === 'native' && (
          <p className="text-xs text-muted">Max sends your full balance minus the network fee.</p>
        )}
        {error && <Banner tone="danger">{error}</Banner>}
      </Screen>
    </form>
  );
}

function Review({
  tx,
  busy,
  error,
  onReject,
  onConfirm,
}: {
  tx: PreparedTx;
  busy: boolean;
  error: string | null;
  onReject: () => void;
  onConfirm: () => void;
}) {
  const { state } = useWallet();
  const net = useNetwork(tx.chainId);
  const native = net.nativeCurrency;
  const fromName = state.accounts.find((a) => a.address === tx.from)?.name ?? 'Your account';
  const isNative = tx.asset.address === null;
  const gwei = (wei: string) =>
    `${Number(formatUnits(BigInt(wei), 9)).toLocaleString(undefined, { maximumFractionDigits: 4 })} gwei`;

  return (
    <Screen
      title="Review"
      footer={
        <>
          <Button variant="secondary" className="flex-1" disabled={busy} onClick={onReject}>
            Reject
          </Button>
          <Button className="flex-1" disabled={busy} onClick={onConfirm}>
            {busy ? 'Sending…' : 'Confirm'}
          </Button>
        </>
      }
    >
      <div className="text-center">
        <p className="text-xs text-muted">You are sending</p>
        <p className="text-xl font-semibold tabular-nums">
          {formatExact(BigInt(tx.amount), tx.asset.decimals)} {tx.asset.symbol}
        </p>
        <p className="text-xs text-muted">on {net.name}</p>
      </div>

      {tx.warnings.map((w, i) => (
        <Banner key={i} tone={w.level === 'warning' ? 'warning' : 'info'}>
          {w.message}
        </Banner>
      ))}

      <dl className="flex flex-col gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted">From</dt>
          <dd>{fromName}</dd>
          <dd>
            <FullAddress address={tx.from} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">To (check every character)</dt>
          <dd>
            <FullAddress address={tx.recipient} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Max network fee</dt>
          <dd className="tabular-nums">
            {formatAmount(BigInt(tx.maxFee), native.decimals, 8)} {native.symbol}
            {tx.l1Fee && <span className="text-xs text-muted"> (includes L1 data fee)</span>}
          </dd>
          <dd className="text-xs text-muted">The actual fee is usually lower.</dd>
        </div>
        {isNative && (
          <div>
            <dt className="text-xs text-muted">Total, at most</dt>
            <dd className="tabular-nums">
              {formatAmount(BigInt(tx.amount) + BigInt(tx.maxFee), native.decimals, 8)}{' '}
              {native.symbol}
            </dd>
          </div>
        )}
      </dl>

      <details className="rounded-xl border border-border p-2 text-xs">
        <summary className="cursor-pointer text-muted">Advanced: raw transaction</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono">
          <dt className="text-muted">to</dt>
          <dd className="break-all">{tx.tx.to}</dd>
          <dt className="text-muted">value</dt>
          <dd>{tx.tx.value} wei</dd>
          <dt className="text-muted">gas</dt>
          <dd>{tx.tx.gas}</dd>
          <dt className="text-muted">maxFee</dt>
          <dd>{gwei(tx.tx.maxFeePerGas)}</dd>
          <dt className="text-muted">priority</dt>
          <dd>{gwei(tx.tx.maxPriorityFeePerGas)}</dd>
          <dt className="text-muted">data</dt>
          <dd className="break-all">{tx.tx.data ?? '0x'}</dd>
        </dl>
        {tx.tx.data && (
          <p className="mt-2 font-sans text-muted">
            data = transfer({tx.recipient}, {tx.amount})
          </p>
        )}
      </details>

      {error && <Banner tone="danger">{error}</Banner>}
    </Screen>
  );
}
