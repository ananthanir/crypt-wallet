import { useCallback, useEffect, useState } from 'react';
import { call, type WalletState } from '../shared/messages';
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
    if (state) document.documentElement.dataset.motion = state.prefs.motion;
  }, [state]);

  if (error) {
    return (
      <Screen title="ananth-wallet">
        <Banner tone="danger">The wallet background is unavailable: {error}</Banner>
        <Button variant="secondary" onClick={() => void refresh()}>
          Try again
        </Button>
      </Screen>
    );
  }
  if (!state) return null; // first paint is a few ms; no spinner needed
  if (!state.initialized) return <Onboarding onDone={setState} />;
  if (!state.unlocked) return <Unlock onUnlocked={setState} />;

  return (
    <WalletProvider state={state} setState={setState} refresh={refresh}>
      <NetworksProvider value={state.networks}>
        <Home />
      </NetworksProvider>
    </WalletProvider>
  );
}
