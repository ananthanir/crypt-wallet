/** How a transaction's status looks, shared by the activity list and its details screen. */
import { formatAmount } from '../../shared/format';
import type { TxDetails, TxRecord } from '../../shared/messages';

export const TX_STATUS: Record<
  TxDetails['status'],
  { label: string; text: string; tile: string; icon: string }
> = {
  confirmed: {
    label: 'Confirmed',
    text: 'text-ok',
    tile: 'bg-ok/10 text-ok',
    icon: 'M5 12.5l4.5 4.5L19 7.5',
  },
  pending: {
    label: 'Pending',
    text: 'text-warning',
    tile: 'bg-warning/10 text-warning',
    icon: 'M12 7v5l3.5 2M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z',
  },
  failed: {
    label: 'Failed',
    text: 'text-danger',
    tile: 'bg-danger/10 text-danger',
    icon: 'M7 7l10 10M17 7L7 17',
  },
  notFound: {
    label: 'Not found yet',
    text: 'text-muted',
    tile: 'bg-surface-2 text-muted',
    icon: 'M9 9.2a3 3 0 1 1 4.2 2.8c-.8.4-1.2 1-1.2 1.8v.4M12 18h.01',
  },
};

/** A tinted, rounded square with the status symbol. */
export function StatusIcon({
  status,
  small = false,
}: {
  status: TxDetails['status'];
  small?: boolean;
}) {
  const s = TX_STATUS[status];
  const size = small ? 'h-8 w-8 rounded-lg' : 'h-9 w-9 rounded-xl';
  return (
    <span className={`flex shrink-0 items-center justify-center ${size} ${s.tile}`}>
      <svg
        viewBox="0 0 24 24"
        width="19"
        height="19"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d={s.icon} />
      </svg>
    </span>
  );
}

/** What the transaction did, in one line. */
export function activityTitle(r: TxRecord): string {
  return r.summary ?? `Sent ${formatAmount(BigInt(r.amount), r.asset.decimals)} ${r.asset.symbol}`;
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** The time for today, otherwise the day (with the year if it isn't this one). */
export function shortTime(ms: number, now = Date.now()): string {
  const then = new Date(ms);
  const today = new Date(now);
  if (then.toDateString() === today.toDateString()) {
    return then.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  return then.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(then.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  });
}
