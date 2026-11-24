/**
 * Optional online fallback (Settings → "Look up unknown functions online", off by default):
 * asks Sourcify's signature API for a 4-byte selector the offline database doesn't know.
 * Only the selector is sent. Results are still checked by re-encoding before use.
 */
const API = 'https://api.4byte.sourcify.dev/signature-database/v1/lookup';
const cache = new Map<string, string[]>();

interface LookupEntry {
  name: string;
  filtered: boolean;
  hasVerifiedContract: boolean;
}

export async function lookupSignaturesOnline(selector: string): Promise<string[]> {
  const key = selector.toLowerCase();
  if (!/^0x[0-9a-f]{8}$/.test(key)) return [];
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const res = await fetch(`${API}?function=${key}&filter=true`, {
      signal: AbortSignal.timeout(5_000),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      result?: { function?: Record<string, LookupEntry[] | null> };
    };
    const entries = json.result?.function?.[key] ?? [];
    const names = entries
      .filter((e) => typeof e?.name === 'string' && !e.filtered)
      .sort((a, b) => Number(b.hasVerifiedContract) - Number(a.hasVerifiedContract))
      .slice(0, 5)
      .map((e) => e.name);
    cache.set(key, names);
    return names;
  } catch {
    return []; // offline or slow: just don't decode
  }
}
