/**
 * Load the bundled offline selector database (data/selectors.bin.gz, built by
 * `pnpm data:selectors`) on first use. If it is missing, decoding still works with the
 * starter signature set; it just guesses fewer function names.
 */
import { loadSelectorDb, setSelectorDb } from '@ananth-wallet/decoder';

let loading: Promise<void> | null = null;

export function ensureSelectorDb(): Promise<void> {
  loading ??= (async () => {
    const res = await fetch(chrome.runtime.getURL('data/selectors.bin.gz'));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const db = await loadSelectorDb(await res.arrayBuffer());
    setSelectorDb(db);
  })().catch((e: unknown) => {
    console.warn('Selector database not loaded; using the starter set.', e);
    loading = Promise.resolve(); // don't retry on every request
  });
  return loading;
}
