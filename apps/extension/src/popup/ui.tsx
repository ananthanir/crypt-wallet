/**
 * Small, calm UI kit. Motion policy: the only transition is a 120 ms colour change on
 * interactive elements. No slides, bounces, pulses or spinners that spin forever.
 */
import {
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { encode } from 'uqr';
import {
  downloadTextFile,
  PHRASE_FILE_NAME,
  phraseJson,
  phraseLine,
} from '../shared/phrase-export';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** True if `className` already sets a class matching `pattern` (so the default is skipped). */
const sets = (className: string | undefined, pattern: RegExp) => pattern.test(className ?? '');

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 font-medium',
        !sets(className, /(^|\s)text-(xs|sm|base|lg)/) && 'text-sm',
        !sets(className, /(^|\s)rounded/) && 'rounded-xl',
        !sets(className, /(^|\s)h-/) && 'h-11',
        !sets(className, /(^|\s)px-/) && 'px-4',
        'transition-colors duration-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:cursor-not-allowed disabled:opacity-40',
        variant === 'primary' && 'bg-fg text-bg hover:opacity-90',
        variant === 'secondary' && 'border border-border bg-bg hover:bg-surface-2',
        variant === 'danger' && 'bg-danger text-white hover:opacity-90',
        variant === 'ghost' && 'text-muted hover:bg-surface-2 hover:text-fg',
        className,
      )}
    />
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-[15px] font-medium">{label}</span>
      {children}
      {error ? (
        <span className="text-sm text-danger" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="text-sm text-muted">{hint}</span>
      ) : null}
    </label>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx(
        'rounded-xl border border-border bg-bg px-3.5 outline-none',
        !sets(className, /(^|\s)h-/) && 'h-12',
        !sets(className, /(^|\s)text-(xs|sm|base|lg)/) && 'text-base',
        'focus:border-fg focus:ring-1 focus:ring-fg',
        className,
      )}
    />
  );
}

/** Password field with a show / hide eye button. */
export function PasswordInput({
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative flex flex-col">
      <Input {...props} type={shown ? 'text' : 'password'} className={cx('pr-12', className)} />
      <button
        type="button"
        onClick={() => setShown(!shown)}
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition-colors duration-fast hover:bg-surface-2 hover:text-fg"
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          {shown ? (
            <>
              <path d="M3 3l18 18" />
              <path d="M10.6 6.2A9.7 9.7 0 0 1 12 6c5 0 8.5 4 9.5 6a12 12 0 0 1-2.6 3.4M6.5 7.6A12 12 0 0 0 2.5 12c1 2 4.5 6 9.5 6 1.3 0 2.5-.3 3.5-.7" />
              <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
            </>
          ) : (
            <>
              <path d="M2.5 12C3.5 10 7 6 12 6s8.5 4 9.5 6c-1 2-4.5 6-9.5 6s-8.5-4-9.5-6Z" />
              <circle cx="12" cy="12" r="3" />
            </>
          )}
        </svg>
      </button>
    </span>
  );
}

/** One line of a details card: the label on the left, the value on the right. */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-2 text-sm">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="min-w-0 break-words text-right">{children}</span>
    </div>
  );
}

/** The label that marks a test network wherever one is named, in the theme's warning colour. */
export function TestnetBadge({
  children = 'Testnet',
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-lg border border-warning/40 bg-warning/10',
        'px-2 py-0.5 align-middle text-xs font-medium text-warning',
        className,
      )}
    >
      {/* A lab flask: this is the place for experiments. */}
      <svg
        viewBox="0 0 24 24"
        width="13"
        height="13"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0"
        aria-hidden
      >
        <path d="M9 3h6M10 3v6.5L4.8 18a2 2 0 0 0 1.7 3h11a2 2 0 0 0 1.7-3L14 9.5V3M7.5 15h9" />
      </svg>
      {children}
    </span>
  );
}

/** A checkbox with its text, in a darker box (used for "I understand..." confirmations). */
export function CheckBox({
  checked,
  onChange,
  disabled,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="flex items-start gap-3 rounded-xl bg-surface-2 p-4 text-sm leading-relaxed">
      <input
        type="checkbox"
        className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[var(--color-fg)]"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cx(
        'rounded-xl border border-border bg-bg p-3.5 font-mono text-sm outline-none',
        'focus:border-fg focus:ring-1 focus:ring-fg',
        props.className,
      )}
    />
  );
}

/** A full-width row that opens something: title, optional description, and an arrow. */
export function NavRow({
  title,
  description,
  onClick,
}: {
  title: string;
  description?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-3 rounded-xl bg-bg px-4 py-3 text-left transition-colors duration-fast hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-[15px] font-medium">{title}</span>
        {description && <span className="text-sm text-muted">{description}</span>}
      </span>
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0 text-muted"
        aria-hidden
      >
        <path d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}

export function Banner({
  tone,
  compact = false,
  children,
}: {
  tone: 'info' | 'warning' | 'danger' | 'ok';
  /** Smaller text and padding, for dense screens. */
  compact?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx(
        'shrink-0 rounded-xl border',
        compact ? 'px-3 py-2 text-xs leading-5' : 'px-3.5 py-3 text-sm leading-relaxed',
        tone === 'info' && 'border-border bg-bg text-fg',
        tone === 'warning' && 'border-warning/40 bg-warning/10 text-fg',
        tone === 'danger' && 'border-danger/40 bg-danger/10 text-fg',
        tone === 'ok' && 'border-ok/40 bg-ok/10 text-fg',
      )}
    >
      {children}
    </div>
  );
}

function BackButton({ onClick, compact }: { onClick: () => void; compact: boolean }) {
  const icon = compact ? 22 : 28;
  return (
    <Button
      variant="ghost"
      className={compact ? 'h-8 w-8 shrink-0 rounded-lg px-0' : 'h-10 w-10 px-0'}
      onClick={onClick}
      aria-label="Back"
    >
      <svg
        viewBox="0 0 24 24"
        width={icon}
        height={icon}
        fill="none"
        stroke="currentColor"
        strokeWidth={compact ? 2 : 1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M16 4 8 12l8 8" />
      </svg>
    </Button>
  );
}

/**
 * Full-height screen: an optional back arrow, a large title with an optional subtitle, the
 * content, and a footer that stays at the bottom (usually the main button).
 *
 * `compact` is for screens full of details: the back arrow sits beside a smaller title, and
 * the content has less space around it.
 */
export function Screen({
  title,
  subtitle,
  onBack,
  children,
  footer,
  compact = false,
}: {
  title: string;
  subtitle?: ReactNode;
  onBack?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="flex h-full flex-col">
      {compact ? (
        <header className="flex shrink-0 items-start gap-1.5 px-3 pb-1 pt-3">
          {onBack && <BackButton onClick={onBack} compact />}
          <div className="min-w-0 flex-1 pt-1">
            <h1 className="text-base font-bold leading-6 tracking-tight">{title}</h1>
            {subtitle && <p className="text-xs leading-4 text-muted">{subtitle}</p>}
          </div>
        </header>
      ) : (
        <>
          {onBack && (
            <div className="shrink-0 px-3 pt-3">
              <BackButton onClick={onBack} compact={false} />
            </div>
          )}
          <header className={cx('shrink-0 px-5 pb-2', onBack ? 'pt-1' : 'pt-6')}>
            <h1 className="text-2xl font-bold leading-tight tracking-tight">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          </header>
        </>
      )}
      <main
        className={cx(
          'flex min-h-0 flex-1 flex-col overflow-y-auto',
          compact ? 'gap-2 px-3 py-2' : 'gap-4 px-5 py-3',
        )}
      >
        {children}
      </main>
      {footer && <footer className="flex shrink-0 gap-2 p-5 pt-3">{footer}</footer>}
    </div>
  );
}

/**
 * The pair of buttons under an address or hash: copy it, or open it on the block explorer.
 * Networks without an explorer get the copy button alone.
 */
export function CopyAndExplore({
  text,
  copyLabel,
  url,
}: {
  text: string;
  copyLabel: string;
  url: string | null;
}) {
  return (
    <div className="flex w-full gap-2">
      {/* flex-auto: each gets room for its own words first, then they share what is left. */}
      <CopyButton text={text} label={copyLabel} className="h-8 flex-auto rounded-lg text-xs" />
      {url && <ExplorerLink href={url} className="flex-auto" />}
    </div>
  );
}

/** Opens a page on the network's block explorer, in a new tab. Looks like the main button. */
export function ExplorerLink({ href, className }: { href: string; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className={cx(
        'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg',
        'bg-fg px-3 text-xs font-medium text-bg',
        'transition-opacity duration-fast hover:opacity-90',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        className,
      )}
    >
      View on explorer
      <svg
        viewBox="0 0 24 24"
        width="13"
        height="13"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0"
        aria-hidden
      >
        <path d="M14 4h6v6M20 4l-9 9M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4" />
      </svg>
    </a>
  );
}

/** Static placeholder block (no pulse animation). */
export function Placeholder({ className }: { className?: string }) {
  return <span className={cx('inline-block rounded-lg bg-surface-2', className)} aria-hidden />;
}

export function CopyButton({
  text,
  label = 'Copy',
  className,
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      className={className}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  );
}

/**
 * Copy the recovery phrase as one line, or save it as a JSON file. Both leave a copy outside
 * the wallet, so a warning says to keep it private.
 */
export function PhraseActions({ mnemonic }: { mnemonic: string }) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Button
          variant="secondary"
          className="flex-1"
          onClick={() => {
            void navigator.clipboard.writeText(phraseLine(mnemonic)).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? 'Copied' : 'Copy to clipboard'}
        </Button>
        <Button
          variant="secondary"
          className="flex-1"
          onClick={() => {
            downloadTextFile(PHRASE_FILE_NAME, phraseJson(mnemonic));
            setSaved(true);
            setTimeout(() => setSaved(false), 1500);
          }}
        >
          {saved ? 'Saved' : 'Download JSON'}
        </Button>
      </div>
      <p className="text-xs text-muted">
        A copy or a file can be read by other programs and anyone who uses this computer. Keep it
        somewhere private, and delete it from the clipboard and Downloads when you are done.
      </p>
    </div>
  );
}

/** QR code rendered as SVG rects (no HTML injection). */
export function QrCode({ value, size = 192 }: { value: string; size?: number }) {
  const { data } = encode(value, { border: 2, ecc: 'M' });
  const n = data.length;
  const rects: ReactNode[] = [];
  data.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />);
    }),
  );
  return (
    <svg
      viewBox={`0 0 ${n} ${n}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code of your address"
      className="rounded bg-white"
    >
      <g fill="#000">{rects}</g>
    </svg>
  );
}

/** Address shown in full, in monospace, grouped in 4s so it can be compared by eye. */
export function FullAddress({ address, size = 'text-xs' }: { address: string; size?: string }) {
  const body = address.slice(2);
  const groups = body.match(/.{1,4}/g) ?? [];
  return (
    <code className={cx('block break-all font-mono leading-relaxed', size)}>
      0x
      {groups.map((g, i) => (
        <span key={i} className={i % 2 ? 'text-muted' : undefined}>
          {g}
        </span>
      ))}
    </code>
  );
}
