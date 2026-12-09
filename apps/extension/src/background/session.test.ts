/**
 * The keyring after a service-worker restart: it is rebuilt from the session key on demand,
 * and a lock (or a new unlock) that happens while that rebuild is in flight must win.
 */
import { Keyring } from '@anfinia/vault';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const PHRASE = 'test test test test test test test test test test test junk';
const PASSWORD = 'test-password-123';

function storageArea() {
  const data: Record<string, unknown> = {};
  return {
    async get(keys: string | string[]) {
      return Object.fromEntries([keys].flat().map((k) => [k, structuredClone(data[k])]));
    },
    async set(values: Record<string, unknown>) {
      Object.assign(data, structuredClone(values));
    },
    async remove(key: string) {
      delete data[key];
    },
  };
}

/** The session module as a freshly restarted worker sees it: nothing in memory. */
async function restartedWorker() {
  vi.resetModules();
  return import('./session');
}

beforeAll(() => {
  vi.stubGlobal('chrome', {
    storage: { local: storageArea(), session: storageArea() },
    alarms: { create: async () => {}, clear: async () => {} },
  });
});
afterAll(() => vi.unstubAllGlobals());

beforeEach(async () => {
  // An unlocked wallet, as left by a worker that has since been stopped.
  const { keyring, vault } = await Keyring.create(PASSWORD, PHRASE, { N: 2 ** 10 });
  const store = await import('./store');
  await store.setStoredVault(vault);
  const session = await restartedWorker();
  await session.setUnlocked(keyring);
});

describe('after a worker restart', () => {
  it('rebuilds the keyring from the session key', async () => {
    const { getKeyring } = await restartedWorker();
    expect((await getKeyring())?.getAccounts()).toHaveLength(1);
  });

  it('stays locked when Lock lands while the keyring is being rebuilt', async () => {
    const { getKeyring, lock } = await restartedWorker();
    const rebuilding = getKeyring(); // e.g. touch() for the same click
    await lock();
    await rebuilding;
    expect(await getKeyring()).toBeNull();
  });

  it('keeps a new unlock when an older rebuild finishes after it', async () => {
    const { getKeyring, setUnlocked } = await restartedWorker();
    const rebuilding = getKeyring();
    const { keyring: fresh } = await Keyring.create(PASSWORD, PHRASE, { N: 2 ** 10 });
    await setUnlocked(fresh);
    await rebuilding;
    expect(await getKeyring()).toBe(fresh);
  });
});
