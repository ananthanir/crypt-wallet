/**
 * Queue of dapp requests waiting for the user, shown one at a time in a single approval window.
 * Closing the window rejects everything still waiting (EIP-1193 code 4001).
 */
import type { Address } from 'viem';
import type { ApprovalView } from '../shared/messages';

export type ApprovalInput =
  | { type: 'connect'; origin: string }
  | { type: 'switchChain'; origin: string; chainId: number; fromChainId: number };

export interface ApprovalResult {
  accounts?: Address[];
}

interface Pending {
  view: ApprovalView;
  resolve: (r: ApprovalResult) => void;
  reject: (e: ApprovalRejected) => void;
}

export class ApprovalRejected extends Error {
  constructor() {
    super('User rejected the request');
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

export function requestApproval(input: ApprovalInput): Promise<ApprovalResult> {
  return new Promise((resolve, reject) => {
    queue.push({ view: { ...input, id: crypto.randomUUID() }, resolve, reject });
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

export function nextApproval(): ApprovalView | null {
  return queue[0]?.view ?? null;
}

export function settleApproval(id: string, approved: boolean, result: ApprovalResult = {}): void {
  const i = queue.findIndex((p) => p.view.id === id);
  if (i < 0) throw new Error('This request is no longer pending');
  const [p] = queue.splice(i, 1);
  if (approved) p!.resolve(result);
  else p!.reject(new ApprovalRejected());
}

export function installApprovalWindowTracking(): void {
  chrome.windows.onRemoved.addListener((closed) => {
    if (closed !== windowId) return;
    windowId = null;
    for (const p of queue.splice(0)) p.reject(new ApprovalRejected());
  });
}
