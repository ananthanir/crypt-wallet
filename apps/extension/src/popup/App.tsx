import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { isExpandedView, openExpandedView } from '../shared/expanded';
import { call, type ThemePref, type WalletState } from '../shared/messages';
import { AppFrame } from './AppFrame';
import { Home } from './screens/Home';
import { Onboarding } from './screens/Onboarding';
import { Unlock } from './screens/Unlock';
import { Banner, Button, Screen } from './ui';
import { WalletProvider } from './wallet';
import { NetworksProvider } from '../shared/networks-context';

export function App() {
  const [state, setState] = useState<WalletState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    () =>
      call('state:get', null).then(
        (s) => {
          setState(s);
          setError(null);
        },
        (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
      ),
    [],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Stay in sync with changes made elsewhere: a dapp switching network, auto-lock,
  // the approval window adding a network, another popup instance.
  useEffect(() => {
    const WATCHED_LOCAL = ['prefs', 'vault', 'customNetworks', 'rpcOverrides', 'sitePermissions'];
    const onChange = (changes: Record<string, unknown>, area: string) => {
      const relevant =
        (area === 'local' && WATCHED_LOCAL.some((k) => k in changes)) ||
        (area === 'session' && 'sessionKey' in changes);
      if (relevant) void refresh();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [refresh]);

  useEffect(() => {
    if (!state) return;
    document.documentElement.dataset.motion = state.prefs.motion;
    document.documentElement.dataset.theme = state.prefs.theme;
  }, [state]);

  // No wallet yet: setup happens in a tab, never in the toolbar popup (which closes when it
  // loses focus, a bad place to write down a recovery phrase). The background normally opens
  // the tab straight from the toolbar icon; this covers the popup opening anyway.
  const setupInTab = state !== null && !state.initialized && !isExpandedView();
  useEffect(() => {
    if (setupInTab) void openExpandedView().finally(() => window.close());
  }, [setupInTab]);

  const setTheme = (theme: ThemePref) => void call('prefs:update', { theme }).then(setState);
  const frame = (content: ReactNode) => (
    <AppFrame theme={state?.prefs.theme} onTheme={setTheme}>
      {content}
    </AppFrame>
  );

  if (error) {
    return frame(
      <Screen title="ananth-wallet">
        <Banner tone="danger">The wallet background is unavailable: {error}</Banner>
        <Button variant="secondary" onClick={() => void refresh()}>
          Try again
        </Button>
      </Screen>,
    );
  }
  if (!state || setupInTab) return null; // first paint is a few ms; no spinner needed
  if (!state.initialized) {
    return frame(<Onboarding onDone={setState} theme={state.prefs.theme} onTheme={setTheme} />);
  }
  if (!state.unlocked) return frame(<Unlock onUnlocked={setState} />);

  return frame(
    <WalletProvider state={state} setState={setState} refresh={refresh}>
      <NetworksProvider value={state.networks}>
        <Home />
      </NetworksProvider>
    </WalletProvider>,
  );
}
