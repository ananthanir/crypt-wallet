import { useRef, useState } from 'react';
import { useWallet } from '../wallet';

export type Detection =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'found'; chainId: string }
  | { status: 'failed'; message: string };

/**
 * Reads the chain ID from an RPC (eth_chainId) for the "Add a network" form.
 *
 * Call `detect` when a URL is complete (pasted, or the field loses focus), not on every
 * keystroke: a half-typed address can be a different, real host. Call `reset` whenever the
 * URL changes, so an answer for an old URL is never applied to a new one.
 */
export function useChainIdDetection(onFound: (chainId: string) => void) {
  const { run } = useWallet();
  const [detection, setDetection] = useState<Detection>({ status: 'idle' });
  /** Number of the newest request; older answers are ignored. */
  const latest = useRef(0);
  /** The URL already asked about, so leaving the field again doesn't repeat the request. */
  const asked = useRef<string | null>(null);

  const reset = () => {
    latest.current += 1;
    asked.current = null;
    setDetection({ status: 'idle' });
  };

  const detect = async (rpcUrl: string) => {
    const url = rpcUrl.trim();
    if (!url || url === asked.current) return;
    asked.current = url;
    const request = ++latest.current;
    setDetection({ status: 'checking' });
    try {
      const { chainId } = await run('network:detectChainId', { rpcUrl: url });
      if (request !== latest.current) return;
      setDetection({ status: 'found', chainId: String(chainId) });
      onFound(String(chainId));
    } catch (e) {
      if (request !== latest.current) return;
      asked.current = null; // leaving the field again retries
      setDetection({ status: 'failed', message: e instanceof Error ? e.message : String(e) });
    }
  };

  return { detection, detect, reset };
}
