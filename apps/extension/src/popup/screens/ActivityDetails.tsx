/** One transaction from the activity list, with its receipt from the chain. */
import { explorerLink } from '@ananth-wallet/networks/links';
import { useEffect, useState, type ReactNode } from 'react';
import type { Address } from 'viem';
import { formatAmount, shortAddress } from '../../shared/format';
import type { TxDetails, TxRecord } from '../../shared/messages';
import { useNetwork } from '../../shared/networks-context';
import { Banner, Button, CopyAndExplore, FullAddress, Screen, TestnetBadge } from '../ui';
import { useLoader, useWallet } from '../wallet';
import { activityTitle, formatTime, StatusIcon, TX_STATUS } from './tx-status';

/** While a transaction isn't final, ask again this often. */
const POLL_MS = 6_000;

export function ActivityDetails({ record, onBack }: { record: TxRecord; onBack: () => void }) {
  const { state, run } = useWallet();
  const net = useNetwork(record.chainId);
  const receipt = useLoader(
    () => run('activity:details', { chainId: record.chainId, hash: record.hash }),
    record.hash,
  );
  const d = receipt.data;
  // Until the receipt arrives, show what the wallet already knows.
  const status = d?.status ?? record.status;

  const waiting = status === 'pending' || status === 'notFound';
  const { reload } = receipt;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(t);
  }, [waiting, reload]);

  const nameOf = (a: Address): string | null => {
    const own = state.accounts.find((x) => x.address.toLowerCase() === a.toLowerCase());
    return own ? `${own.name} (yours)` : (d?.labels[a] ?? null);
  };
  const native = net.nativeCurrency;
  const coins = (v: string) => `${formatAmount(BigInt(v), native.decimals, 8)} ${native.symbol}`;
  const url = explorerLink(net.explorerUrl, 'tx', record.hash);
  const deploys = d != null && d.status !== 'notFound' && d.to === null;
  // A token sent from the wallet's Send screen goes to the token contract, for the recipient.
  const tokenSend = record.asset.address !== null;

  return (
    <Screen compact title="Transaction" subtitle={activityTitle(record)} onBack={onBack}>
      <div className="shrink-0 rounded-xl bg-bg px-3 py-2">
        <p className="text-xs text-muted">Transaction hash</p>
        <FullAddress address={record.hash} size="text-[11px]" />
        <div className="mt-1.5">
          <CopyAndExplore text={record.hash} copyLabel="Copy hash" url={url} />
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5 rounded-xl bg-bg px-3 py-2">
        <StatusIcon status={status} small />
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-semibold leading-5 ${TX_STATUS[status].text}`} role="status">
            {TX_STATUS[status].label}
          </p>
          <p className="text-[11px] leading-4 text-muted">
            {d?.minedAt ? formatTime(d.minedAt) : `Sent ${formatTime(record.createdAt)}`}
          </p>
        </div>
        {BigInt(record.amount) > 0n && (
          // Struck through when it failed: this amount did not move.
          <p
            className={`text-right text-base font-semibold tabular-nums ${status === 'failed' ? 'text-muted line-through' : ''}`}
          >
            {formatAmount(BigInt(record.amount), record.asset.decimals)}{' '}
            <span className="text-muted">{record.asset.symbol}</span>
          </p>
        )}
      </div>

      {status === 'failed' && (
        <Banner compact tone="danger">
          Reverted. Nothing changed, but the fee was paid.
        </Banner>
      )}
      {status === 'notFound' && (
        <Banner compact tone="info">
          The network doesn’t know this transaction yet. If this doesn’t change, it was probably
          dropped or replaced.
        </Banner>
      )}
      {receipt.error && (
        <>
          <Banner compact tone="warning">
            Could not load the receipt. {receipt.error}
          </Banner>
          <Button
            variant="secondary"
            className="h-8 shrink-0 rounded-lg text-xs"
            onClick={() => void reload()}
          >
            Try again
          </Button>
        </>
      )}
      {!d && !receipt.error && <p className="text-xs text-muted">Reading the receipt…</p>}

      {d && d.transfers.length > 0 && <Transfers d={d} nameOf={nameOf} />}

      <div className="shrink-0 divide-y divide-border rounded-xl bg-bg">
        <AddressRow label="From" address={record.from} name={nameOf(record.from)} />
        {tokenSend ? (
          <>
            <AddressRow label="To" address={record.recipient} name={nameOf(record.recipient)} />
            <AddressRow
              label="Token contract"
              address={record.asset.address!}
              name={nameOf(record.asset.address!)}
            />
          </>
        ) : deploys ? (
          d.deployed ? (
            <AddressRow label="New contract" address={d.deployed} name={nameOf(d.deployed)} />
          ) : (
            <p className="flex justify-between px-3 py-1.5 text-xs">
              <span className="text-muted">New contract</span> Created once mined
            </p>
          )
        ) : (
          <AddressRow
            label="To"
            address={d?.to ?? record.recipient}
            name={nameOf(d?.to ?? record.recipient)}
          />
        )}
      </div>

      <dl className="grid shrink-0 grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 rounded-xl bg-bg px-3 py-2 text-xs leading-5">
        <Fact label="Network">
          {net.name}
          {net.testnet && <TestnetBadge className="ml-2" />}
        </Fact>
        {record.origin && <Fact label="Requested by">{new URL(record.origin).host}</Fact>}
        {d?.blockNumber && (
          <Fact label="Block">
            {Number(d.blockNumber).toLocaleString('en-US')}
            {d.confirmations !== null && (
              <span className="text-muted">
                {' '}
                · {d.confirmations.toLocaleString('en-US')} confirmation
                {d.confirmations === 1 ? '' : 's'}
              </span>
            )}
          </Fact>
        )}
        {d?.fee && (
          <Fact label="Network fee">
            <span className="font-medium">{coins(d.fee)}</span>
            {d.l1Fee && (
              <span className="block text-[11px] text-muted">
                incl. L1 data fee {coins(d.l1Fee)}
              </span>
            )}
          </Fact>
        )}
        {d?.gasUsed && (
          <Fact label="Gas used">
            {Number(d.gasUsed).toLocaleString('en-US')}
            {d.gasLimit && (
              <span className="text-muted">
                {' '}
                of {Number(d.gasLimit).toLocaleString('en-US')} limit
              </span>
            )}
          </Fact>
        )}
        {d?.gasPrice && <Fact label="Gas price">{formatAmount(BigInt(d.gasPrice), 9)} gwei</Fact>}
        {d?.nonce != null && <Fact label="Nonce">{d.nonce}</Fact>}
      </dl>
    </Screen>
  );
}

/** One line of the facts list: the label on the left, the value on the right. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right">{children}</dd>
    </>
  );
}

/** Label, name and a copy button on one line; the full address under them, to be checked. */
function AddressRow({
  label,
  address,
  name,
}: {
  label: string;
  address: Address;
  name: string | null;
}) {
  return (
    <div className="px-3 py-1.5">
      <div className="flex items-center gap-2 text-xs">
        <span className="shrink-0 text-muted">{label}</span>
        {name && <span className="min-w-0 truncate font-medium">{name}</span>}
        <CopyIconButton text={address} label={`Copy ${label.toLowerCase()} address`} />
      </div>
      {/* Small enough for the whole address to fit on one line in the 360 px popup. */}
      <FullAddress address={address} size="text-[11px]" />
    </div>
  );
}

/** A small copy button showing only a symbol: two sheets, then a tick once copied. */
function CopyIconButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      aria-label={label}
      title={copied ? 'Copied' : label}
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
      className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted transition-colors duration-fast hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
    >
      <svg
        viewBox="0 0 24 24"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={copied ? 'text-ok' : undefined}
        aria-hidden
      >
        {copied ? (
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        ) : (
          <>
            <rect x="9" y="9" width="11" height="11" rx="2" />
            <path d="M5 15a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2h8a1 1 0 0 1 1 1" />
          </>
        )}
      </svg>
    </button>
  );
}

function Transfers({ d, nameOf }: { d: TxDetails; nameOf: (a: Address) => string | null }) {
  const who = (a: Address) => (
    <span title={a} className={nameOf(a) ? undefined : 'font-mono'}>
      {nameOf(a) ?? shortAddress(a)}
    </span>
  );
  return (
    <section className="shrink-0 rounded-xl bg-bg">
      <h2 className="px-3 pt-2 text-xs text-muted">Tokens moved</h2>
      <ul className="divide-y divide-border">
        {d.transfers.map((t, i) => (
          <li key={i} className="px-3 py-1 text-xs leading-5">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 break-words text-[13px] font-medium tabular-nums">
                {t.amount}
              </span>
              {t.copycat && (
                <span
                  className="shrink-0 text-warning"
                  title="Uses a well-known token's name but is not the verified token. It may be a copycat."
                >
                  not verified
                </span>
              )}
            </span>
            <span className="block text-[11px] leading-4 text-muted">
              from {who(t.from)} to {who(t.to)}
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t border-border px-3 py-1 text-[11px] text-muted">
        {d.moreTransfers > 0 && `And ${d.moreTransfers} more. `}
        As reported by the token contracts.
      </p>
    </section>
  );
}
