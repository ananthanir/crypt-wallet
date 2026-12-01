/**
 * The network fee of a transaction about to be sent: a summary row with an Edit button, and
 * the page where the fee settings are changed. Used by the Send screen and by dapp approvals.
 * The page only proposes settings; the background checks and applies them.
 */
import { useState, type ReactNode } from 'react';
import {
  feeError,
  feeWarnings,
  gwei,
  likelyFee,
  maxTotalFee,
  parseGasLimit,
  parseGwei,
  sameSettings,
  toFees,
  toSettings,
} from '../../shared/fees';
import { formatAmount } from '../../shared/format';
import type { FeeContext, FeeSettings } from '../../shared/messages';
import { useNetwork } from '../../shared/networks-context';
import { Banner, Button, Input, Screen } from '../ui';
import { useAction } from '../wallet';

function useCoins(chainId: number) {
  const { nativeCurrency } = useNetwork(chainId);
  return (wei: bigint) =>
    `${formatAmount(wei, nativeCurrency.decimals, 8)} ${nativeCurrency.symbol}`;
}

const optionalWei = (v: string | null) => (v === null ? null : BigInt(v));

/** "Max network fee … [Edit]" on a review screen. */
export function FeeRow({
  chainId,
  settings,
  context,
  maxFee,
  l1Fee,
  onEdit,
}: {
  chainId: number;
  settings: FeeSettings;
  context: FeeContext;
  maxFee: string;
  l1Fee: string | null;
  onEdit: () => void;
}) {
  const coins = useCoins(chainId);
  const likely = likelyFee(toFees(settings), context, optionalWei(l1Fee));
  return (
    <div className="flex shrink-0 items-center gap-3 rounded-xl bg-bg px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted">
          Max network fee
          {context.edited && (
            <span className="ml-1.5 rounded-lg bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-fg">
              Edited
            </span>
          )}
        </p>
        <p className="text-sm font-semibold tabular-nums">{coins(BigInt(maxFee))}</p>
        <p className="text-[11px] leading-4 text-muted">
          Likely about {coins(likely)}
          {l1Fee !== null && ' · includes the L1 data fee'}
        </p>
      </div>
      <Button
        variant="secondary"
        className="h-8 shrink-0 rounded-lg px-3 text-xs"
        aria-label="Edit network fee"
        onClick={onEdit}
      >
        <svg
          viewBox="0 0 24 24"
          width="13"
          height="13"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5v5M8 14.5v5" />
        </svg>
        Edit
      </Button>
    </div>
  );
}

/** One setting: its name, a number box with its unit, and a line of help or what's wrong. */
function Setting({
  label,
  unit,
  value,
  onChange,
  hint,
  error,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (value: string) => void;
  hint: ReactNode;
  error: string | null;
}) {
  return (
    <label className="flex shrink-0 flex-col gap-1">
      <span className="text-sm font-medium">{label}</span>
      <span className="relative flex flex-col">
        <Input
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!error}
          className={`h-10 pr-14 text-sm tabular-nums ${error ? 'border-danger' : ''}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted">
          {unit}
        </span>
      </span>
      {error ? (
        <span className="text-xs text-danger" role="alert">
          {error}
        </span>
      ) : (
        <span className="text-xs leading-4 text-muted">{hint}</span>
      )}
    </label>
  );
}

export function FeeEditor({
  chainId,
  settings,
  context,
  l1Fee,
  sendsMax = false,
  onSave,
  onBack,
}: {
  chainId: number;
  /** The settings the transaction has now. */
  settings: FeeSettings;
  context: FeeContext;
  l1Fee: string | null;
  /** Sending the whole balance, so the amount moves with the fee. */
  sendsMax?: boolean;
  /** Apply new settings and leave this page; throws with a message if they're refused. */
  onSave: (settings: FeeSettings) => Promise<void>;
  onBack: () => void;
}) {
  const net = useNetwork(chainId);
  const coins = useCoins(chainId);
  const { busy, error, act } = useAction();
  // Exact decimals, so that saving without a change keeps exactly the same numbers.
  const [maxFeeText, setMaxFeeText] = useState(() => gwei(settings.maxFeePerGas));
  const [tipText, setTipText] = useState(() => gwei(settings.maxPriorityFeePerGas));
  const [gasText, setGasText] = useState(settings.gas);

  const maxFeePerGas = parseGwei(maxFeeText);
  const maxPriorityFeePerGas = parseGwei(tipText);
  const gas = parseGasLimit(gasText);
  const typed =
    maxFeePerGas !== null && maxPriorityFeePerGas !== null && gas !== null
      ? { gas, maxFeePerGas, maxPriorityFeePerGas }
      : null;
  const problem = typed ? feeError(typed) : null;
  const usable = problem ? null : typed;
  const l1 = optionalWei(l1Fee);
  const nowContext = {
    ...context,
    edited: !!usable && !sameSettings(toSettings(usable), context.suggested),
  };
  const warnings = usable ? feeWarnings(usable, nowContext) : [];
  const aboutGas = problem?.includes('gas limit') ? problem : null;

  const useSuggested = () => {
    setMaxFeeText(gwei(context.suggested.maxFeePerGas));
    setTipText(gwei(context.suggested.maxPriorityFeePerGas));
    setGasText(context.suggested.gas);
  };

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        if (!usable) return;
        const next = toSettings(usable);
        if (sameSettings(next, settings)) onBack();
        else void act(() => onSave(next));
      }}
    >
      <Screen
        compact
        title="Edit network fee"
        subtitle={`On ${net.name}`}
        onBack={onBack}
        footer={
          <>
            <Button variant="secondary" className="flex-1" disabled={busy} onClick={onBack}>
              Cancel
            </Button>
            <Button type="submit" className="flex-1" disabled={busy || !usable}>
              {busy ? 'Checking…' : 'Save'}
            </Button>
          </>
        }
      >
        <div className="shrink-0 rounded-xl bg-bg px-3 py-2" aria-live="polite">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-xs text-muted">Max network fee</span>
            <span className="text-base font-semibold tabular-nums">
              {usable ? coins(maxTotalFee(usable, l1)) : '—'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="text-muted">You’ll likely pay about</span>
            <span className="tabular-nums">
              {usable ? coins(likelyFee(usable, context, l1)) : '—'}
            </span>
          </div>
          {nowContext.edited && (
            <div className="flex items-baseline justify-between gap-3 text-xs text-muted">
              <span>With the suggested fee, about</span>
              <span className="tabular-nums">
                {coins(likelyFee(toFees(context.suggested), context, l1))}
              </span>
            </div>
          )}
        </div>

        <Setting
          label="Max fee per gas"
          unit="gwei"
          value={maxFeeText}
          onChange={setMaxFeeText}
          error={maxFeePerGas === null ? 'Enter a number, like 2.5' : null}
          hint={
            context.baseFeePerGas === null
              ? 'The most you pay for each unit of gas.'
              : `The most you pay per unit of gas. Network base fee: ${gwei(context.baseFeePerGas)} gwei.`
          }
        />
        <Setting
          label="Priority fee (tip)"
          unit="gwei"
          value={tipText}
          onChange={setTipText}
          error={
            maxPriorityFeePerGas === null
              ? 'Enter a number, like 0.5'
              : problem?.includes('priority')
                ? problem
                : null
          }
          hint={`A higher tip is usually included sooner. Suggested: ${gwei(context.suggested.maxPriorityFeePerGas)} gwei.`}
        />
        <Setting
          label="Gas limit"
          unit="gas"
          value={gasText}
          onChange={setGasText}
          error={gas === null ? 'Enter a whole number' : aboutGas}
          hint={
            context.estimatedGas === null
              ? 'Only the gas actually used is charged.'
              : `This transaction needs about ${Number(context.estimatedGas).toLocaleString('en-US')}. Only gas used is charged.`
          }
        />

        <Button
          variant="ghost"
          className="h-8 shrink-0 self-start rounded-lg px-2 text-xs"
          disabled={usable !== null && sameSettings(toSettings(usable), context.suggested)}
          onClick={useSuggested}
        >
          ↺ Use the suggested fee
        </Button>

        {warnings.map((w) => (
          <Banner key={w.message} compact tone={w.level === 'danger' ? 'danger' : 'warning'}>
            {w.message}
          </Banner>
        ))}
        {sendsMax && (
          <p className="text-xs text-muted">
            You’re sending your whole balance, so the amount changes with the fee.
          </p>
        )}
        {l1Fee !== null && (
          <p className="text-xs text-muted">
            The L1 data fee is set by the network and can’t be changed.
          </p>
        )}
        {error && (
          <Banner compact tone="danger">
            {error}
          </Banner>
        )}
      </Screen>
    </form>
  );
}
