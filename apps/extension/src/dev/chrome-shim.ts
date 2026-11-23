/**
 * DEV ONLY. A minimal in-page stand-in for the chrome.* APIs the wallet uses, so the real
 * background code and popup can run together in a normal browser tab (`pnpm dev:ui`).
 * Never included in the extension build. Storage is in memory and resets on reload.
 */
type Listener = (
  msg: unknown,
  sender: chrome.runtime.MessageSender,
  send: (r: unknown) => void,
) => boolean | void;

function area() {
  const data = new Map<string, unknown>();
  const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
  return {
    async get(keys: string | string[] | null) {
      const list = keys === null ? [...data.keys()] : Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) if (data.has(k)) out[k] = clone(data.get(k));
      return out;
    },
    async set(items: Record<string, unknown>) {
      for (const [k, v] of Object.entries(items)) data.set(k, clone(v));
    },
    async remove(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k);
    },
    async setAccessLevel() {},
  };
}

const listeners: Listener[] = [];
const alarmListeners: ((a: { name: string }) => void)[] = [];
const alarms = new Map<string, ReturnType<typeof setTimeout>>();
const extOrigin = `${location.origin}/`;

const shim = {
  runtime: {
    id: 'dev-extension',
    getURL: (p: string) => extOrigin + p.replace(/^\//, ''),
    onMessage: { addListener: (l: Listener) => listeners.push(l) },
    sendMessage: (msg: unknown) =>
      new Promise((resolve) => {
        const sender = { id: 'dev-extension', url: location.href } as chrome.runtime.MessageSender;
        // JSON round-trip, like real extension messaging.
        const wire = JSON.parse(JSON.stringify(msg)) as unknown;
        for (const l of listeners) l(wire, sender, (r) => resolve(JSON.parse(JSON.stringify(r))));
      }),
  },
  storage: { local: area(), session: area() },
  alarms: {
    async create(name: string, info: { delayInMinutes: number }) {
      clearTimeout(alarms.get(name));
      alarms.set(
        name,
        setTimeout(() => alarmListeners.forEach((l) => l({ name })), info.delayInMinutes * 60_000),
      );
    },
    async clear(name: string) {
      clearTimeout(alarms.get(name));
      return alarms.delete(name);
    },
    onAlarm: { addListener: (l: (a: { name: string }) => void) => alarmListeners.push(l) },
  },
};

(globalThis as unknown as { chrome: unknown }).chrome = shim;

export {};
