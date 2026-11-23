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

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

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
        'inline-flex h-9 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium',
        'transition-colors duration-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-accent text-white hover:bg-accent/90',
        variant === 'secondary' && 'border border-border bg-bg hover:bg-surface',
        variant === 'danger' && 'bg-danger text-white hover:bg-danger/90',
        variant === 'ghost' && 'text-muted hover:bg-surface hover:text-fg',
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
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {error ? (
        <span className="text-xs text-danger" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="text-xs text-muted">{hint}</span>
      ) : null}
    </label>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx(
        'h-9 rounded-md border border-border bg-bg px-2.5 text-sm outline-none',
        'focus:border-accent focus:ring-1 focus:ring-accent',
        className,
      )}
    />
  );
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cx(
        'rounded-md border border-border bg-bg p-2.5 font-mono text-sm outline-none',
        'focus:border-accent focus:ring-1 focus:ring-accent',
        props.className,
      )}
    />
  );
}

export function Banner({
  tone,
  children,
}: {
  tone: 'info' | 'warning' | 'danger' | 'ok';
  children: ReactNode;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx(
        'rounded-md border px-3 py-2 text-xs leading-relaxed',
        tone === 'info' && 'border-border bg-surface text-fg',
        tone === 'warning' && 'border-warning/40 bg-warning/10 text-fg',
        tone === 'danger' && 'border-danger/40 bg-danger/10 text-fg',
        tone === 'ok' && 'border-ok/40 bg-ok/10 text-fg',
      )}
    >
      {children}
    </div>
  );
}

/** Full-height screen with an optional back button and a sticky footer. */
export function Screen({
  title,
  onBack,
  children,
  footer,
}: {
  title: string;
  onBack?: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
        {onBack && (
          <Button variant="ghost" className="h-8 w-8 px-0" onClick={onBack} aria-label="Back">
            ←
          </Button>
        )}
        <h1 className="text-sm font-semibold">{title}</h1>
      </header>
      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">{children}</main>
      {footer && (
        <footer className="flex shrink-0 gap-2 border-t border-border p-3">{footer}</footer>
      )}
    </div>
  );
}

/** Static placeholder block (no pulse animation). */
export function Placeholder({ className }: { className?: string }) {
  return <span className={cx('inline-block rounded bg-surface', className)} aria-hidden />;
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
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
export function FullAddress({ address }: { address: string }) {
  const body = address.slice(2);
  const groups = body.match(/.{1,4}/g) ?? [];
  return (
    <code className="block break-all font-mono text-xs leading-relaxed">
      0x
      {groups.map((g, i) => (
        <span key={i} className={i % 2 ? 'text-muted' : undefined}>
          {g}
        </span>
      ))}
    </code>
  );
}
