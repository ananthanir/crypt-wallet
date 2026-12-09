/**
 * Queue of dapp requests waiting for the user, shown one at a time in a single approval window.
 * Closing the window rejects everything still waiting (EIP-1193 code 4001).
 */
import type { Address } from 'viem';
import type { ApprovalInput, ApprovalView, FeeSettings, TxApproval } from '../shared/messages';

export type { ApprovalInput };

export interface ApprovalResult {
  accounts?: Address[];
}

/** For transactions: apply the user's fee settings, returning what would then be signed. */
export type EditFees = (settings: FeeSettings, current: TxApproval) => Promise<TxApproval>;

interface Pending {
  view: ApprovalView;
  resolve: (r: unknown) => void;
  reject: (e: unknown) => void;
  onApprove?: (r: ApprovalResult, view: ApprovalView) => Promise<unknown>;
  editFees?: EditFees;
}

export class ApprovalRejected extends Error {
  constructor() {
    super('User rejected the request');
  }
}

/** The site already has too many requests waiting for the user. */
export class ApprovalQueueFull extends Error {
  constructor() {
    super('This site has too many requests waiting. Check the wallet window.');
  }
}

const queue: Pending[] = [];
let windowId: number | null = null;
let opening: Promise<void> | null = null;

const WIDTH = 380;
const HEIGHT = 640;

async function openWindow(): Promise<void> {
  if (windowId !== null) {
    try {
      await chrome.windows.update(windowId, { focused: true });
      return;
    } catch {
      windowId = null; // was closed without us noticing
    }
  }
  let left: number | undefined;
  let top: number | undefined;
  try {
    const last = await chrome.windows.getLastFocused();
    if (last.left !== undefined && last.width !== undefined && last.top !== undefined) {
      left = Math.max(0, last.left + last.width - WIDTH - 20);
      top = last.top + 80;
    }
  } catch {
    // no focused window; let Chrome place it
  }
  const win = await chrome.windows.create({
    url: chrome.runtime.getURL('approval.html'),
    type: 'popup',
    width: WIDTH,
    height: HEIGHT,
    left,
    top,
    focused: true,
  });
  windowId = win?.id ?? null;
}

export function hasPending(predicate: (v: ApprovalView) => boolean): boolean {
  return queue.some((p) => predicate(p.view));
}

/**
 * Queue a request for the user. If `onApprove` is given, it runs when the user confirms
 * (e.g. sign and broadcast), its result is what the dapp receives, and if it throws, the
 * error is shown in the approval window as well as returned to the dapp. It is given the
 * request as it stands at that moment: the same thing the user was shown, including any
 * change made through `editFees`.
 */
export function requestApproval(input: ApprovalInput): Promise<ApprovalResult>;
export function requestApproval<T>(
  input: ApprovalInput,
  onApprove: (r: ApprovalResult, view: ApprovalView) => Promise<T>,
  editFees?: EditFees,
): Promise<T>;
export function requestApproval<T>(
  input: ApprovalInput,
  onApprove?: (r: ApprovalResult, view: ApprovalView) => Promise<T>,
  editFees?: EditFees,
): Promise<T | ApprovalResult> {
  return new Promise((resolve, reject) => {
    if (!canQueue(input.origin)) {
      reject(new ApprovalQueueFull());
      return;
    }
    queue.push({
      view: { ...input, id: crypto.randomUUID() } as ApprovalView,
      resolve: resolve as (r: unknown) => void,
      reject,
      onApprove: onApprove as Pending['onApprove'],
      editFees,
    });
    opening ??= openWindow().finally(() => {
      opening = null;
    });
    opening.catch(() => {
      // Could not open a window: fail the request instead of hanging forever.
      const i = queue.findIndex((p) => p.resolve === resolve);
      if (i >= 0) queue.splice(i, 1)[0]!.reject(new ApprovalRejected());
    });
  });
}

/** Most requests one site may have waiting, and most in total, so a site cannot flood the queue. */
export const MAX_PENDING_PER_ORIGIN = 5;
export const MAX_PENDING_TOTAL = 20;

/** True if `origin` may queue another request. */
export function canQueue(origin: string): boolean {
  return (
    queue.length < MAX_PENDING_TOTAL &&
    queue.filter((p) => p.view.origin === origin).length < MAX_PENDING_PER_ORIGIN
  );
}

export function nextApproval(): ApprovalView | null {
  return queue[0]?.view ?? null;
}

/** A waiting request by id, wherever it is in the queue. */
export function findApproval(id: string): ApprovalView | null {
  return queue.find((p) => p.view.id === id)?.view ?? null;
}

/** Resolves once the approved action finished; throws its error so the window can show it. */
export async function settleApproval(
  id: string,
  approved: boolean,
  result: ApprovalResult = {},
): Promise<void> {
  const i = queue.findIndex((p) => p.view.id === id);
  if (i < 0) throw new Error('This request is no longer pending');
  const p = queue.splice(i, 1)[0]!;
  if (!approved) {
    p.reject(new ApprovalRejected());
    return;
  }
  if (!p.onApprove) {
    p.resolve(result);
    return;
  }
  try {
    p.resolve(await p.onApprove(result, p.view));
  } catch (e) {
    p.reject(e);
    throw e;
  }
}

/** The account a request would sign with, if it signs anything. */
export function signerOf(view: ApprovalView): Address | null {
  if (view.type === 'transaction') return view.tx.from;
  if (view.type === 'signMessage' || view.type === 'signTypedData') return view.from;
  return null;
}

/**
 * Reject the waiting requests that match, e.g. a site's after it was disconnected. Closes the
 * approval window if nothing is left in it.
 */
export function rejectPending(predicate: (v: ApprovalView) => boolean): void {
  for (let i = queue.length - 1; i >= 0; i--) {
    if (predicate(queue[i]!.view)) queue.splice(i, 1)[0]!.reject(new ApprovalRejected());
  }
  if (queue.length === 0 && windowId !== null) {
    const id = windowId;
    windowId = null;
    void chrome.windows.remove(id).catch(() => {});
  }
}

/** Change the fee of a transaction still waiting for the user. */
export async function setApprovalFees(id: string, settings: FeeSettings): Promise<ApprovalView> {
  const gone = () => new Error('This request is no longer pending');
  const p = queue.find((x) => x.view.id === id);
  if (!p || p.view.type !== 'transaction' || !p.editFees) throw gone();
  const tx = await p.editFees(settings, p.view.tx);
  // Confirmed, rejected or closed while the new fee was being checked: leave it be.
  if (!queue.includes(p) || p.view.type !== 'transaction') throw gone();
  p.view = { ...p.view, tx };
  return p.view;
}

export function installApprovalWindowTracking(): void {
  chrome.windows.onRemoved.addListener((closed) => {
    if (closed !== windowId) return;
    windowId = null;
    for (const p of queue.splice(0)) p.reject(new ApprovalRejected());
  });
}
