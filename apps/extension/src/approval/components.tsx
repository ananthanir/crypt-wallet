/** Building blocks for the approval screens. Static, no animation. */
import type { Confidence, DecodedParam, DecodedValue, Warning } from '@ananth-wallet/decoder';
import { revealHidden } from '@ananth-wallet/decoder/format';
import { maxUint256 } from 'viem';
import { useEffect, useState, type ReactNode } from 'react';
import { shortAddress } from '../shared/format';
import { Banner } from '../popup/ui';

export function Warnings({ warnings }: { warnings: Warning[] }) {
  if (warnings.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {warnings.map((w, i) => (
        <Banner
          key={i}
          tone={w.level === 'danger' ? 'danger' : w.level === 'warning' ? 'warning' : 'info'}
        >
          {w.level === 'danger' && <strong>Danger: </strong>}
          {w.message}
        </Banner>
      ))}
    </div>
  );
}

/** How long Confirm stays disabled after a request appears. */
export const ARM_DELAY_MS = 1000;

/**
 * False for a moment after a request is shown. Requests are queued, so without this a
 * double click (or a click a site times to land as the next request appears) could approve
 * the next request unseen. Screens are keyed by request id, so each request starts disarmed.
 */
export function useArmed(delayMs = ARM_DELAY_MS): boolean {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), delayMs);
    return () => clearTimeout(t);
  }, [delayMs]);
  return armed;
}

/** Danger warnings must be acknowledged before Confirm is enabled. */
export function useDangerAck(warnings: Warning[]) {
  const hasDanger = warnings.some((w) => w.level === 'danger');
  const [ack, setAck] = useState(false);
  const checkbox = hasDanger ? (
    <label className="flex items-start gap-2 rounded-xl border border-danger/40 p-2 text-sm">
      <input
        type="checkbox"
        className="mt-0.5"
        checked={ack}
        onChange={(e) => setAck(e.target.checked)}
      />
      I have read the warnings and want to continue anyway.
    </label>
  ) : null;
  const armed = useArmed();
  return { canConfirm: armed && (!hasDanger || ack), checkbox };
}

const CONFIDENCE: Record<Confidence, { label: string; tone: string; hint: string }> = {
  verified: {
    label: 'Known contract',
    tone: 'text-ok border-ok/40',
    hint: 'Decoded with the bundled ABI for this contract.',
  },
  standard: {
    label: 'Token standard',
    tone: 'text-ok border-ok/40',
    hint: 'Matched a standard token function (ERC-20/721/1155).',
  },
  guessed: {
    label: 'Guessed',
    tone: 'text-warning border-warning/40',
    hint: 'Matched only by function signature. The contract might do something else.',
  },
  none: {
    label: 'Not decoded',
    tone: 'text-danger border-danger/40',
    hint: 'The wallet could not read this call.',
  },
};

export function ConfidenceBadge({ confidence }: { confidence: Confidence }) {
  const c = CONFIDENCE[confidence];
  return (
    <span
      title={c.hint}
      className={`inline-block rounded-lg border px-1.5 py-0.5 text-[11px] font-medium ${c.tone}`}
    >
      {c.label}
    </span>
  );
}

export function AddressLine({
  address,
  labels,
}: {
  address: string;
  labels: Record<string, string>;
}) {
  const label = labels[address];
  return (
    <span className="flex flex-col">
      {label && <span className="text-xs font-medium">{label}</span>}
      <code className="break-all font-mono text-[11px] text-muted">{address}</code>
    </span>
  );
}

function ValueView({
  value,
  labels,
}: {
  value: DecodedValue;
  labels: Record<string, string>;
}): ReactNode {
  switch (value.kind) {
    case 'address':
      return <AddressLine address={value.value} labels={labels} />;
    case 'number': {
      const n = BigInt(value.value);
      return (
        <code className="break-all font-mono text-[11px]">
          {n === maxUint256 ? 'max uint256 (unlimited)' : value.value}
        </code>
      );
    }
    case 'bool':
      return <code className="font-mono text-[11px]">{String(value.value)}</code>;
    case 'string':
      return (
        <span className="whitespace-pre-wrap break-all text-xs">{revealHidden(value.value)}</span>
      );
    case 'bytes': {
      const len = (value.value.length - 2) / 2;
      return (
        <code className="break-all font-mono text-[11px] text-muted" title={value.value}>
          {len > 64 ? `${value.value.slice(0, 66)}… (${len} bytes)` : value.value}
        </code>
      );
    }
    case 'array':
      return value.items.length === 0 ? (
        <span className="text-xs text-muted">(empty)</span>
      ) : (
        <ol className="flex flex-col gap-1 border-l border-border pl-2">
          {value.items.map((item, i) => (
            <li key={i} className="flex gap-1.5">
              <span className="text-[11px] text-muted">[{i}]</span>
              <ValueView value={item} labels={labels} />
            </li>
          ))}
        </ol>
      );
    case 'tuple':
      return (
        <div className="border-l border-border pl-2">
          <Params params={value.fields} labels={labels} />
        </div>
      );
  }
}

export function Params({
  params,
  labels,
}: {
  params: DecodedParam[];
  labels: Record<string, string>;
}) {
  if (params.length === 0) return <p className="text-xs text-muted">No arguments.</p>;
  return (
    <dl className="flex flex-col gap-1.5">
      {params.map((p, i) => (
        <div key={i}>
          <dt className="text-[11px] text-muted">
            {p.name ? revealHidden(p.name) : `arg ${i}`}{' '}
            <span className="opacity-70">({revealHidden(p.type)})</span>
          </dt>
          <dd>
            <ValueView value={p.value} labels={labels} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[11px] text-muted">{label}</span>
      <div className="text-sm">{children}</div>
    </div>
  );
}

export function Section({
  title,
  children,
  defaultOpen = true,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details open={defaultOpen} className="rounded-xl border border-border p-2">
      <summary className="cursor-pointer text-xs font-medium text-muted">{title}</summary>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </details>
  );
}

export function AccountName({
  address,
  labels,
}: {
  address: string;
  labels: Record<string, string>;
}) {
  return (
    <span>
      {labels[address] ?? 'Account'}{' '}
      <span className="font-mono text-xs text-muted">{shortAddress(address)}</span>
    </span>
  );
}
