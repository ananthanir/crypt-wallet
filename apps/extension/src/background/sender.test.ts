import { describe, expect, it } from 'vitest';
import { isOwnExtensionPage } from './sender';

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const BASE = `chrome-extension://${ID}/`;
const ORIGIN = `chrome-extension://${ID}`;

describe('isOwnExtensionPage', () => {
  it('accepts the toolbar popup and the approval window', () => {
    expect(isOwnExtensionPage({ id: ID, url: `${BASE}popup.html`, origin: ORIGIN }, ID, BASE)).toBe(
      true,
    );
    expect(isOwnExtensionPage({ id: ID, url: `${BASE}approval.html` }, ID, BASE)).toBe(true);
  });

  it('accepts the expanded view, which runs in a tab', () => {
    const sender = { id: ID, url: `${BASE}popup.html?view=expanded`, origin: ORIGIN };
    expect(isOwnExtensionPage(sender, ID, BASE)).toBe(true);
  });

  it('rejects our own content script running inside a web page', () => {
    const sender = { id: ID, url: 'https://evil.example/', origin: 'https://evil.example' };
    expect(isOwnExtensionPage(sender, ID, BASE)).toBe(false);
  });

  it('rejects other extensions and look-alike URLs', () => {
    expect(isOwnExtensionPage({ id: 'other', url: `${BASE}popup.html` }, ID, BASE)).toBe(false);
    expect(
      isOwnExtensionPage(
        { id: ID, url: `${BASE}popup.html`, origin: 'https://x.example' },
        ID,
        BASE,
      ),
    ).toBe(false);
    expect(
      isOwnExtensionPage({ id: ID, url: `chrome-extension://${ID}x/popup.html` }, ID, BASE),
    ).toBe(false);
    expect(isOwnExtensionPage({ id: ID }, ID, BASE)).toBe(false);
  });
});
