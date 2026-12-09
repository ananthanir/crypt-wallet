/**
 * Keyring lifecycle: unlock, lock, restore after service-worker restart, auto-lock.
 *
 * MV3 service workers are stopped after ~30 s idle, which drops in-memory state. To avoid
 * asking for the password every time, the vault key is kept in chrome.storage.session
 * (memory-only, cleared when the browser closes, not readable by content scripts) and the
 * keyring is rebuilt from it on demand. Locking clears it.
 */
import { InvalidPasswordError, Keyring, KeyringLockedError } from '@anfinia/vault';
import { clearSessionKey, getPrefs, getSessionKey, getStoredVault, setSessionKey } from './store';

const AUTOLOCK_ALARM = 'autolock';

let keyring: Keyring | null = null;
let restoring: Promise<Keyring | null> | null = null;
/**
 * Bumped by every lock and unlock. A rebuild from the session key that started before one of
 * them is out of date when it finishes, and is thrown away: otherwise a Lock pressed while the
 * keyring was being rebuilt would be undone a moment later.
 */
let generation = 0;

const lockListeners: (() => void)[] = [];
/** Called after every unlock and lock (including auto-lock), e.g. to notify dapps. */
export function onLockStateChange(listener: () => void): void {
  lockListeners.push(listener);
}
const emitLockChange = () => lockListeners.forEach((l) => l());

async function restore(): Promise<Keyring | null> {
  const [sessionKey, vault] = await Promise.all([getSessionKey(), getStoredVault()]);
  if (!sessionKey || vault === undefined) return null;
  try {
    return await Keyring.unlockWithSessionKey(vault, sessionKey);
  } catch (e) {
    // Stale or invalid session key (e.g. vault replaced). Fall back to locked.
    await clearSessionKey();
    if (e instanceof InvalidPasswordError) return null;
    throw e;
  }
}

/** The unlocked keyring, restoring it from the session if the worker restarted. */
export async function getKeyring(): Promise<Keyring | null> {
  if (keyring && !keyring.isLocked) return keyring;
  const started = generation;
  if (!restoring) {
    const attempt: Promise<Keyring | null> = restore().finally(() => {
      if (restoring === attempt) restoring = null; // a newer attempt may have replaced it
    });
    restoring = attempt;
  }
  const k = await restoring;
  if (generation !== started) {
    k?.lock(); // locked or unlocked anew meanwhile: that decision stands
    return keyring && !keyring.isLocked ? keyring : null;
  }
  if (k) keyring = k;
  return keyring;
}

export async function requireKeyring(): Promise<Keyring> {
  const k = await getKeyring();
  if (!k) throw new KeyringLockedError();
  return k;
}

/** Install an unlocked keyring (after create or password unlock). */
export async function setUnlocked(k: Keyring): Promise<void> {
  generation++;
  restoring = null;
  keyring?.lock();
  keyring = k;
  await setSessionKey(k.exportSessionKey());
  await touch();
  emitLockChange();
}

export async function lock(): Promise<void> {
  generation++;
  restoring = null;
  keyring?.lock();
  keyring = null;
  await clearSessionKey();
  await chrome.alarms.clear(AUTOLOCK_ALARM);
  emitLockChange();
}

/** Reset the idle auto-lock timer. Called on every UI request while unlocked. */
export async function touch(): Promise<void> {
  // getKeyring, not the bare variable: right after a worker restart the keyring is only in
  // session storage, and the user's first action must still push the auto-lock back.
  if (!(await getKeyring())) return;
  const { autoLockMinutes } = await getPrefs();
  await chrome.alarms.create(AUTOLOCK_ALARM, { delayInMinutes: Math.max(1, autoLockMinutes) });
}

export function installAutoLock(): void {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === AUTOLOCK_ALARM) void lock();
  });
}
