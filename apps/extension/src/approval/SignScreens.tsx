import { useNetwork } from '../shared/networks-context';
import type { DecodedCall } from '@ananth-wallet/decoder';
import { revealHidden } from '@ananth-wallet/decoder/format';
import { formatUnits } from 'viem';
import { formatAmount } from '../shared/format';
import type { ApprovalView } from '../shared/messages';
import { Button, Screen } from '../popup/ui';
import { FeeRow } from '../popup/screens/FeeEditor';
import { useAction } from '../popup/wallet';
import {
  AccountName,
  AddressLine,
  ConfidenceBadge,
  Params,
  Row,
  Section,
  useDangerAck,
  Warnings,
} from './components';
import { SiteHeader } from './SiteHeader';

type Settle = (approved: boolean) => Promise<void>;

function Footer({
  busy,
  canConfirm,
  confirmLabel,
  onReject,
  onConfirm,
}: {
  busy: boolean;
  canConfirm: boolean;
  confirmLabel: string;
  onReject: () => void;
  onConfirm: () => void;
}) {
  return (
    <>
      <Button variant="secondary" className="flex-1" disabled={busy} onClick={onReject}>
        Reject
      </Button>
      <Button className="flex-1" disabled={busy || !canConfirm} onClick={onConfirm}>
        {busy ? 'Working…' : confirmLabel}
      </Button>
    </>
  );
}

function CallDetails({ call, labels }: { call: DecodedCall; labels: Record<string, string> }) {
  return (
    <div className="flex flex-col gap-2">
      <Row label="Function">
        <span className="flex flex-wrap items-center gap-1.5">
          <code className="font-mono text-xs">{call.signature}</code>
          <ConfidenceBadge confidence={call.confidence} />
        </span>
      </Row>
      <Row label="Contract">
        <AddressLine
          address={call.to}
          labels={{ ...labels, ...(call.contractName ? { [call.to]: call.contractName } : {}) }}
        />
      </Row>
      {call.steps ? (
        <Row label="Steps">
          <ol className="flex flex-col gap-2">
            {call.steps.map((s, i) => (
              <li key={i} className="rounded-lg border border-border p-1.5">
                <p className="text-xs font-medium">
                  {i + 1}. {s.label}
                  {s.allowRevert && <span className="text-muted"> (may fail)</span>}
                </p>
                {s.params ? (
                  <Params params={s.params} labels={labels} />
                ) : (
                  <p className="text-[11px] text-muted">Arguments not decoded.</p>
                )}
              </li>
            ))}
          </ol>
        </Row>
      ) : call.inner ? (
        <Row label="Calls in this batch">
          <ol className="flex flex-col gap-2">
            {call.inner.map((c, i) => (
              <li key={i} className="rounded-lg border border-border p-1.5">
                <CallDetails call={c} labels={labels} />
              </li>
            ))}
          </ol>
        </Row>
      ) : (
        <Row label="Arguments">
          <Params params={call.params} labels={labels} />
        </Row>
      )}
    </div>
  );
}

export function TransactionScreen({
  view,
  settle,
  onEditFees,
}: {
  view: Extract<ApprovalView, { type: 'transaction' }>;
  settle: Settle;
  onEditFees: () => void;
}) {
  const { tx } = view;
  const net = useNetwork(tx.chainId);
  const n = net.nativeCurrency;
  const { busy, error, act } = useAction();
  const { canConfirm, checkbox } = useDangerAck(tx.warnings);
  const value = BigInt(tx.value);
  const gwei = (wei: string) =>
    `${Number(formatUnits(BigInt(wei), 9)).toLocaleString(undefined, { maximumFractionDigits: 4 })} gwei`;
  const d = tx.decoded;

  return (
    <Screen
      title="Transaction request"
      footer={
        <Footer
          busy={busy}
          canConfirm={canConfirm}
          confirmLabel="Confirm"
          onReject={() => void act(() => settle(false))}
          onConfirm={() => void act(() => settle(true))}
        />
      }
    >
      <SiteHeader origin={view.origin} compact />
      <div className="rounded-xl border border-border bg-bg p-3">
        <p className="text-[11px] text-muted">This transaction will</p>
        <p className="text-base font-semibold leading-snug">{revealHidden(tx.summary)}</p>
        <p className="mt-1 text-xs text-muted">
          on {net.name}
          {d.kind === 'call' && (
            <>
              {' · '}
              <ConfidenceBadge confidence={d.call.confidence} />
            </>
          )}
          {d.kind === 'unknown' && (
            <>
              {' · '}
              <ConfidenceBadge confidence="none" />
            </>
          )}
        </p>
      </div>

      <Warnings warnings={tx.warnings} />

      <div className="grid grid-cols-2 gap-3">
        <Row label="From">
          <AccountName address={tx.from} labels={tx.labels} />
        </Row>
        {value > 0n && (
          <Row label="Sends">
            <span className="tabular-nums">
              {formatAmount(value, n.decimals, 8)} {n.symbol}
            </span>
          </Row>
        )}
      </div>

      <FeeRow
        chainId={tx.chainId}
        settings={tx}
        context={tx.fees}
        maxFee={tx.maxFee}
        l1Fee={tx.l1Fee}
        onEdit={onEditFees}
      />

      {d.kind === 'call' && (
        <Section title="What it calls">
          <CallDetails call={d.call} labels={tx.labels} />
        </Section>
      )}
      {(d.kind === 'native-transfer' || d.kind === 'unknown') && tx.to && (
        <Row label="To">
          <AddressLine address={tx.to} labels={tx.labels} />
        </Row>
      )}

      <Section title="Raw transaction" defaultOpen={false}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-[11px]">
          <dt className="text-muted">to</dt>
          <dd className="break-all">{tx.to ?? '(contract creation)'}</dd>
          <dt className="text-muted">value</dt>
          <dd>{tx.value} wei</dd>
          <dt className="text-muted">gas</dt>
          <dd>{tx.gas}</dd>
          <dt className="text-muted">maxFee</dt>
          <dd>{gwei(tx.maxFeePerGas)}</dd>
          <dt className="text-muted">priority</dt>
          <dd>{gwei(tx.maxPriorityFeePerGas)}</dd>
          <dt className="text-muted">data</dt>
          <dd className="max-h-32 overflow-y-auto break-all">{tx.data ?? '0x'}</dd>
        </dl>
      </Section>

      {checkbox}
      {error && <Warnings warnings={[{ level: 'danger', message: error }]} />}
    </Screen>
  );
}

export function SignMessageScreen({
  view,
  settle,
}: {
  view: Extract<ApprovalView, { type: 'signMessage' }>;
  settle: Settle;
}) {
  const { busy, error, act } = useAction();
  const { canConfirm, checkbox } = useDangerAck(view.warnings);
  const s = view.siwe;
  return (
    <Screen
      title="Signature request"
      footer={
        <Footer
          busy={busy}
          canConfirm={canConfirm}
          confirmLabel="Sign"
          onReject={() => void act(() => settle(false))}
          onConfirm={() => void act(() => settle(true))}
        />
      }
    >
      <SiteHeader origin={view.origin} compact />
      <div className="rounded-xl border border-border bg-bg p-3">
        <p className="text-base font-semibold">{revealHidden(view.summary)}</p>
        <p className="mt-1 text-xs text-muted">
          Signing a message does not send a transaction or cost a fee.
        </p>
      </div>
      <Warnings warnings={view.warnings} />
      <Row label="Account">
        <AccountName address={view.from} labels={view.labels} />
      </Row>
      {s && (
        <Section title="Sign-in details">
          <Row label="Website">{revealHidden(s.domain)}</Row>
          {s.uri && <Row label="URI">{revealHidden(s.uri)}</Row>}
          {s.chainId !== null && <Row label="Chain ID">{s.chainId}</Row>}
          {s.expirationTime && <Row label="Expires">{revealHidden(s.expirationTime)}</Row>}
        </Section>
      )}
      <Row label="Message">
        {view.text !== null ? (
          <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-bg p-2 font-mono text-xs">
            {revealHidden(view.text)}
          </pre>
        ) : (
          <code className="block max-h-48 overflow-y-auto break-all rounded-lg border border-border bg-bg p-2 font-mono text-[11px]">
            {view.raw}
          </code>
        )}
      </Row>
      {checkbox}
      {error && <Warnings warnings={[{ level: 'danger', message: error }]} />}
    </Screen>
  );
}

export function SignTypedDataScreen({
  view,
  settle,
}: {
  view: Extract<ApprovalView, { type: 'signTypedData' }>;
  settle: Settle;
}) {
  const { busy, error, act } = useAction();
  const { canConfirm, checkbox } = useDangerAck(view.warnings);
  const verifying = view.domain.verifyingContract;
  return (
    <Screen
      title="Signature request"
      footer={
        <Footer
          busy={busy}
          canConfirm={canConfirm}
          confirmLabel="Sign"
          onReject={() => void act(() => settle(false))}
          onConfirm={() => void act(() => settle(true))}
        />
      }
    >
      <SiteHeader origin={view.origin} compact />
      <div className="rounded-xl border border-border bg-bg p-3">
        <p className="text-[11px] text-muted">This signature will</p>
        <p className="text-base font-semibold leading-snug">{revealHidden(view.summary)}</p>
        <p className="mt-1 text-xs text-muted">
          No transaction is sent now, but the signature can be used later.
        </p>
      </div>
      <Warnings warnings={view.warnings} />
      <Row label="Account">
        <AccountName address={view.from} labels={view.labels} />
      </Row>
      <Section title="Signed for">
        {view.domain.name && <Row label="App">{revealHidden(view.domain.name)}</Row>}
        {view.domain.chainId && <Row label="Chain ID">{revealHidden(view.domain.chainId)}</Row>}
        {verifying && (
          <Row label="Contract">
            <AddressLine address={verifying} labels={view.labels} />
          </Row>
        )}
      </Section>
      <Section title={`Message (${revealHidden(view.primaryType)})`}>
        <Params params={view.fields} labels={view.labels} />
      </Section>
      {checkbox}
      {error && <Warnings warnings={[{ level: 'danger', message: error }]} />}
    </Screen>
  );
}
