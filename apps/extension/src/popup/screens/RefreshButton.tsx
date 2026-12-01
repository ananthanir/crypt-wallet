import { useEffect, useState } from 'react';
import { Button } from '../ui';

/** How long the tick stays after a successful refresh. */
const DONE_MS = 1500;

/**
 * Manual refresh. While loading it is disabled and dimmed; afterwards it shows a tick for a
 * moment, so a refresh that changes no numbers still visibly happened. Nothing spins (the
 * wallet's motion policy). If the refresh fails, the screen shows the error and the button
 * simply returns, ready to try again.
 */
export function RefreshButton({ onRefresh }: { onRefresh: () => Promise<boolean> }) {
  const [phase, setPhase] = useState<'idle' | 'busy' | 'done'>('idle');
  useEffect(() => {
    if (phase !== 'done') return;
    const t = setTimeout(() => setPhase('idle'), DONE_MS);
    return () => clearTimeout(t);
  }, [phase]);

  return (
    <Button
      variant="ghost"
      className="h-8 w-8 shrink-0 rounded-lg px-0"
      aria-label="Refresh"
      title="Refresh balances and activity"
      aria-busy={phase === 'busy'}
      disabled={phase === 'busy'}
      onClick={() => {
        setPhase('busy');
        void onRefresh().then((ok) => setPhase(ok ? 'done' : 'idle'));
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width="17"
        height="17"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={phase === 'done' ? 'shrink-0 text-ok' : 'shrink-0'}
        aria-hidden
      >
        {phase === 'done' ? (
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        ) : (
          <>
            <path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5" />
            <path d="M20 3.5v5h-5" />
          </>
        )}
      </svg>
      <span className="sr-only" aria-live="polite">
        {phase === 'done' ? 'Updated' : ''}
      </span>
    </Button>
  );
}
