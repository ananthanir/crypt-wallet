/**
 * DEV ONLY. A minimal in-page stand-in for the chrome.* APIs the wallet uses, so the real
 * background code, popup, approval window and content bridge can run together in a normal
 * browser tab (`pnpm dev:ui`). Never included in the extension build.
 * Storage is in memory and resets on reload.
 */
type Sender = chrome.runtime.MessageSender;
type Listener = (msg: unknown, sender: Sender, send: (r: unknown) => void) => boolean | void;

type ChangeListener = (
  changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
  area: string,
) => void;
const changeListeners: ChangeListener[] = [];

/** Like chrome.storage, fires onChanged (async) after every write or removal. */
function area(name: 'local' | 'session') {
  const data = new Map<string, unknown>();
  const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
  const emit = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => {
    if (Object.keys(changes).length === 0) return;
    setTimeout(() => changeListeners.forEach((l) => l(changes, name)), 0);
  };
  return {
    async get(keys: string | string[] | null) {
      const list = keys === null ? [...data.keys()] : Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) if (data.has(k)) out[k] = clone(data.get(k));
      return out;
    },
    async set(items: Record<string, unknown>) {
      const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: clone(data.get(k)), newValue: clone(v) };
        data.set(k, clone(v));
      }
      emit(changes);
    },
    async remove(keys: string | string[]) {
      const changes: Record<string, { oldValue?: unknown }> = {};
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        if (data.has(k)) changes[k] = { oldValue: clone(data.get(k)) };
        data.delete(k);
      }
      emit(changes);
    },
    async setAccessLevel() {},
  };
}

const json = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
const listeners: Listener[] = [];
const alarmListeners: ((a: { name: string }) => void)[] = [];
const windowRemovedListeners: ((id: number) => void)[] = [];
const alarms = new Map<string, ReturnType<typeof setTimeout>>();
const extOrigin = `${location.origin}/`;
const EXTENSION_ID = 'dev-extension';
export const DAPP_TAB_ID = 1;
const APPROVAL_WINDOW_ID = 99;

/** Deliver a message to background listeners as if sent by `sender`. */
function dispatch(msg: unknown, sender: Sender): Promise<unknown> {
  return new Promise((resolve) => {
    const wire = json(msg);
    for (const l of listeners) l(wire, sender, (r) => resolve(json(r)));
  });
}

/** Hooks the dev pages use to play the parts Chrome normally plays. */
export const harness = {
  /** What the content script in the dapp tab calls. */
  sendFromContentScript: (msg: unknown) =>
    dispatch(msg, {
      id: EXTENSION_ID,
      tab: { id: DAPP_TAB_ID } as chrome.tabs.Tab,
      frameId: 0,
      origin: location.origin,
      url: location.href,
    }),
  /** Set by the dapp page: receives background → tab messages. */
  onTabMessage: null as ((msg: unknown) => void) | null,
  /** Set by the dapp page: shows the approval "window". */
  onOpenApprovalWindow: null as (() => void) | null,
  /** Call when the approval "window" is closed by the user. */
  closeApprovalWindow: () => windowRemovedListeners.forEach((l) => l(APPROVAL_WINDOW_ID)),
};

const shim = {
  runtime: {
    id: EXTENSION_ID,
    getURL: (p: string) => extOrigin + p.replace(/^\//, ''),
    onMessage: { addListener: (l: Listener) => listeners.push(l) },
    // Extension pages (popup, approval) → background.
    sendMessage: (msg: unknown) => dispatch(msg, { id: EXTENSION_ID, url: location.href }),
  },
  tabs: {
    async sendMessage(tabId: number, msg: unknown) {
      if (tabId !== DAPP_TAB_ID || !harness.onTabMessage) throw new Error('No receiver');
      harness.onTabMessage(json(msg));
    },
  },
  windows: {
    async create() {
      harness.onOpenApprovalWindow?.();
      return { id: APPROVAL_WINDOW_ID };
    },
    async update() {
      harness.onOpenApprovalWindow?.();
      return { id: APPROVAL_WINDOW_ID };
    },
    async getLastFocused() {
      return {};
    },
    onRemoved: { addListener: (l: (id: number) => void) => windowRemovedListeners.push(l) },
  },
  storage: {
    local: area('local'),
    session: area('session'),
    onChanged: {
      addListener: (l: ChangeListener) => changeListeners.push(l),
      removeListener: (l: ChangeListener) => {
        const i = changeListeners.indexOf(l);
        if (i >= 0) changeListeners.splice(i, 1);
      },
    },
  },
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
