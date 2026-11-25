import type { ReactNode } from 'react';
import type { ThemePref } from '../shared/messages';

export const THEME_LABELS: Record<ThemePref, string> = {
  system: 'Match system',
  light: 'Light',
  dark: 'Dark',
};

/** Line icons (stroke follows the text colour), so they look the same on every platform. */
const ICONS: Record<ThemePref, ReactNode> = {
  light: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
    </>
  ),
  dark: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />,
  system: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor" />
    </>
  ),
};

const ORDER: ThemePref[] = ['light', 'dark', 'system'];

/**
 * Light / dark / match-system switch as three symbols in a solid pill. Used top-right on the
 * welcome page (where it has to work before a wallet exists) and in Settings.
 */
export function ThemeSelect({
  value,
  onChange,
  className = '',
}: {
  value: ThemePref;
  onChange: (theme: ThemePref) => void;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className={`inline-flex gap-1 rounded-xl bg-fg p-1 ${className}`}
    >
      {ORDER.map((t) => {
        const active = value === t;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={THEME_LABELS[t]}
            title={THEME_LABELS[t]}
            onClick={() => onChange(t)}
            className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors duration-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              active ? 'bg-bg text-fg' : 'text-bg opacity-70 hover:opacity-100'
            }`}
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
              {ICONS[t]}
            </svg>
          </button>
        );
      })}
    </div>
  );
}
