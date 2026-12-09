import type { ReactNode } from 'react';
import { isExpandedView } from '../shared/expanded';
import type { ThemePref } from '../shared/messages';
import { ThemeSelect } from './ThemeSelect';

/**
 * The frame every screen sits in: a soft card with large rounded corners on the page.
 *
 *  - Expanded view (browser tab): a top bar with the wordmark on the left and the theme
 *    switch on the right, and the card centred below it.
 *  - Toolbar popup and approval window: no top bar; the card fills the window with a small
 *    margin, so the screens look the same at 360 px wide.
 */
export function AppFrame({
  children,
  theme,
  onTheme,
}: {
  children: ReactNode;
  theme?: ThemePref;
  onTheme?: (theme: ThemePref) => void;
}) {
  if (!isExpandedView()) {
    return (
      <div className="h-full bg-bg p-1.5">
        <div className="h-full overflow-hidden rounded-3xl bg-surface">{children}</div>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex shrink-0 items-center justify-between px-8 py-5">
        <span className="text-base font-black leading-[0.9] tracking-tight text-brand">
          Anfinia
          <br />
          Wallet
        </span>
        {theme && onTheme && <ThemeSelect value={theme} onChange={onTheme} />}
      </header>
      <div className="flex min-h-0 flex-1 justify-center px-4 pb-8">
        <div className="h-full max-h-[52rem] w-full max-w-[30rem] overflow-hidden rounded-3xl bg-surface">
          {children}
        </div>
      </div>
    </div>
  );
}
