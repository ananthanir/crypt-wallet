/**
 * Who may call the wallet's UI methods (unlock, send, reveal phrase, …): only this
 * extension's own pages. That is the toolbar popup, the approval window, and the expanded
 * view, which is our popup.html opened in a normal browser tab.
 *
 * The check uses the page URL and origin, which Chrome fills in itself. A content script
 * runs inside a web page, so its sender URL and origin are the web page's, never ours, and it
 * fails here even though it belongs to this extension. Whether the sender is in a tab does
 * not matter: the expanded view is in a tab, and the popup is not.
 *
 * Our pages can't be framed by websites: there are no web_accessible_resources and the CSP
 * has frame-ancestors 'none'.
 */
export interface SenderInfo {
  id?: string;
  url?: string;
  origin?: string;
}

export function isOwnExtensionPage(sender: SenderInfo, extensionId: string, baseUrl: string) {
  const origin = baseUrl.replace(/\/$/, '');
  return (
    sender.id === extensionId &&
    typeof sender.url === 'string' &&
    sender.url.startsWith(baseUrl) &&
    (sender.origin === undefined || sender.origin === origin)
  );
}
