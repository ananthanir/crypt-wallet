import { describe, expect, it } from 'vitest';
import { expandedUrl, isExpandedSearch } from './expanded';

describe('expanded view', () => {
  it('recognises the expanded view from the query string only', () => {
    expect(isExpandedSearch('?view=expanded')).toBe(true);
    expect(isExpandedSearch('')).toBe(false);
    expect(isExpandedSearch('?view=popup')).toBe(false);
    expect(isExpandedSearch('?other=1&view=expanded')).toBe(true);
  });

  it('builds the tab URL from the popup URL, dropping any other query or hash', () => {
    const url = expandedUrl('chrome-extension://abc/popup.html?x=1#h');
    expect(url).toBe('chrome-extension://abc/popup.html?view=expanded');
    expect(isExpandedSearch(new URL(url).search)).toBe(true);
  });
});
