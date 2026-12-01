import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { call, type Method, type Params, type Result, type WalletState } from '../shared/messages';

interface WalletCtx {
  state: WalletState;
  /** Call the background; if it returns a WalletState, it replaces the current one. */
  run: <M extends Method>(method: M, params: Params<M>) => Promise<Result<M>>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<WalletCtx | null>(null);

export function useWallet(): WalletCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useWallet outside provider');
  return c;
}

const isWalletState = (x: unknown): x is WalletState =>
  !!x && typeof x === 'object' && 'initialized' in x && 'unlocked' in x && 'prefs' in x;

export function WalletProvider({
  state,
  setState,
  refresh,
  children,
}: {
  state: WalletState;
  setState: (s: WalletState) => void;
  refresh: () => Promise<void>;
  children: ReactNode;
}) {
  const run = useCallback(
    async <M extends Method>(method: M, params: Params<M>): Promise<Result<M>> => {
      try {
        const result = await call(method, params);
        if (isWalletState(result)) setState(result);
        return result;
      } catch (e) {
        // The background may have auto-locked; re-sync so the UI shows the unlock screen.
        if (e instanceof Error && /locked/i.test(e.message)) void refresh();
        throw e;
      }
    },
    [setState, refresh],
  );
  const value = useMemo(() => ({ state, run, refresh }), [state, run, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Async action with a busy flag and an error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, act };
}

type Loaded<T> = { key: string; value: T } | { key: string; error: string };

/**
 * Load data from the background whenever `key` changes (e.g. `${chainId}:${address}`).
 * Results are tagged with their key, so data for a previous account/network is never shown.
 */
export function useLoader<T>(load: () => Promise<T>, key: string) {
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  const [loaded, setLoaded] = useState<Loaded<T> | null>(null);

  /** Resolves to whether the load worked; it never rejects (the error is kept in state). */
  const fetchFor = useCallback((k: string, isCancelled: () => boolean = () => false) => {
    return loadRef.current().then(
      (value) => {
        if (!isCancelled()) setLoaded({ key: k, value });
        return true;
      },
      (e: unknown) => {
        if (!isCancelled())
          setLoaded({ key: k, error: e instanceof Error ? e.message : String(e) });
        return false;
      },
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchFor(key, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [key, fetchFor]);

  const reload = useCallback(() => fetchFor(key), [key, fetchFor]);
  const current = loaded?.key === key ? loaded : null;
  return {
    data: current && 'value' in current ? current.value : null,
    error: current && 'error' in current ? current.error : null,
    reload,
  };
}
