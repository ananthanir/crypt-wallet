/**
 * Expanded view: the same popup UI opened in a full browser tab (popup.html?view=expanded),
 * like MetaMask's "expand view". The toolbar popup closes whenever it loses focus, which makes
 * long tasks (pasting a long address, reading a review, switching to a block explorer)
 * awkward; a tab stays open.
 */
const PARAM = 'view';
const VALUE = 'expanded';

/** True when a page URL's query string asks for the expanded view. */
export function isExpandedSearch(search: string): boolean {
  return new URLSearchParams(search).get(PARAM) === VALUE;
}

/** URL of the expanded view for a given popup.html URL. */
export function expandedUrl(popupUrl: string): string {
  const url = new URL(popupUrl);
  url.search = '';
  url.hash = '';
  url.searchParams.set(PARAM, VALUE);
  return url.toString();
}

/** Is this page the expanded view? */
export const isExpandedView = (): boolean => isExpandedSearch(globalThis.location?.search ?? '');

/**
 * Open the expanded view in a tab, or focus the one that is already open (so repeated clicks
 * never pile up tabs). Needs no extra permission: runtime.getContexts lists our own pages.
 */
export async function openExpandedView(): Promise<void> {
  const target = expandedUrl(chrome.runtime.getURL('popup.html'));
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['TAB' as chrome.runtime.ContextType],
  });
  const existing = contexts.find((c) => c.documentUrl === target && c.tabId >= 0);
  if (existing) {
    await chrome.tabs.update(existing.tabId, { active: true });
    if (existing.windowId >= 0) await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: target });
  }
}
