import { beforeAll, describe, expect, it } from 'vitest';

// Minimal stand-in for the chrome.windows API the approval queue uses.
beforeAll(() => {
  (globalThis as { chrome?: unknown }).chrome = {
    runtime: { getURL: (p: string) => `chrome-extension://test/${p}` },
    windows: {
      create: async () => ({ id: 1 }),
      update: async () => ({}),
      getLastFocused: async () => ({}),
      onRemoved: { addListener: () => {} },
    },
  };
});

describe('approval queue limits', () => {
  it('refuses more than a few waiting requests from one site, but not from others', async () => {
    const { ApprovalQueueFull, canQueue, MAX_PENDING_PER_ORIGIN, nextApproval, requestApproval } =
      await import('./approvals');
    const spam = 'https://spam.example';
    for (let i = 0; i < MAX_PENDING_PER_ORIGIN; i++) {
      void requestApproval({ type: 'connect', origin: spam }).catch(() => {});
    }
    expect(canQueue(spam)).toBe(false);
    await expect(requestApproval({ type: 'connect', origin: spam })).rejects.toBeInstanceOf(
      ApprovalQueueFull,
    );
    expect(canQueue('https://other.example')).toBe(true);
    expect(nextApproval()?.origin).toBe(spam);
  });
});
