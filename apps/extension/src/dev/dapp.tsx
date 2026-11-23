/**
 * DEV ONLY: a test dapp on the left, the wallet popup on the right, and the approval
 * window as an overlay, all wired through the real inpage provider, content bridge and
 * background code. Run `pnpm --filter @ananth-wallet/extension dev:ui` and open /dapp.html.
 */
import { DAPP_TAB_ID, harness } from './chrome-shim';
import '../background/index';
import { startBridge } from '../content/bridge';
import {
  announce,
  createProvider,
  installWindowEthereum,
  type Eip1193Provider,
} from '../inpage/provider';
import type { EventMessage, RpcResponse } from '../shared/provider-protocol';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App } from '../popup/App';
import { ApprovalApp } from '../approval/ApprovalApp';
import '../popup/styles.css';

void DAPP_TAB_ID;

// Content script + inpage provider, exactly as in a real tab.
startBridge({
  win: window,
  sendToBackground: (m) => harness.sendFromContentScript(m) as Promise<RpcResponse | undefined>,
  onBackgroundEvent: (h) => (harness.onTabMessage = (m) => h(m as EventMessage)),
});
const injected = createProvider(window);
announce(window, injected, crypto.randomUUID());
installWindowEthereum(window, injected);

let approvalRoot: Root | null = null;
let approvalEl: HTMLDivElement | null = null;
harness.onOpenApprovalWindow = () => {
  if (approvalRoot) return;
  approvalEl = document.createElement('div'); // fresh container per "window"
  document.body.append(approvalEl);
  approvalEl.className =
    'fixed right-4 top-4 h-[640px] w-[380px] border border-border bg-bg shadow-lg';
  approvalEl.dataset.testid = 'approval-window';
  approvalRoot = createRoot(approvalEl);
  approvalRoot.render(
    <StrictMode>
      <div className="flex h-full flex-col">
        <div className="flex h-7 items-center justify-between border-b border-border bg-surface px-2 text-xs text-muted">
          approval window
          <button aria-label="Close approval window" onClick={closeApproval}>
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1">
          <ApprovalApp onEmpty={hideApproval} />
        </div>
      </div>
    </StrictMode>,
  );
};
function hideApproval() {
  approvalRoot?.unmount();
  approvalRoot = null;
  approvalEl?.remove();
  approvalEl = null;
}
function closeApproval() {
  hideApproval();
  harness.closeApprovalWindow();
}

interface Announced {
  info: { name: string; rdns: string; uuid: string; icon: string };
  provider: Eip1193Provider;
}

function Dapp() {
  const [wallets, setWallets] = useState<Announced[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const add = (line: string) =>
    setLog((l) => [`${new Date().toLocaleTimeString()}  ${line}`, ...l].slice(0, 40));

  useEffect(() => {
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent<Announced>).detail;
      setWallets((w) => (w.some((x) => x.info.uuid === d.info.uuid) ? w : [...w, d]));
    };
    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    const eth = (window as unknown as { ethereum: Eip1193Provider }).ethereum;
    const onAccounts = (a: unknown) => add(`event accountsChanged ${JSON.stringify(a)}`);
    const onChain = (c: unknown) => add(`event chainChanged ${JSON.stringify(c)}`);
    const onConnect = (c: unknown) => add(`event connect ${JSON.stringify(c)}`);
    eth.on('accountsChanged', onAccounts).on('chainChanged', onChain).on('connect', onConnect);
    return () => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
      eth.removeListener('accountsChanged', onAccounts);
      eth.removeListener('chainChanged', onChain);
      eth.removeListener('connect', onConnect);
    };
  }, []);

  const provider = wallets[0]?.provider;
  const req = (method: string, params?: unknown[]) => async () => {
    if (!provider) return;
    add(`→ ${method}`);
    try {
      add(`← ${method} ${JSON.stringify(await provider.request({ method, params }))}`);
    } catch (e) {
      const err = e as { code?: number; message?: string };
      add(`✗ ${method} [${err.code}] ${err.message}`);
    }
  };

  const buttons: [string, () => Promise<void>][] = [
    ['eth_requestAccounts', req('eth_requestAccounts')],
    ['eth_accounts', req('eth_accounts')],
    ['eth_chainId', req('eth_chainId')],
    ['switch → Base', req('wallet_switchEthereumChain', [{ chainId: '0x2105' }])],
    ['switch → 0x999 (unknown)', req('wallet_switchEthereumChain', [{ chainId: '0x999' }])],
    ['eth_blockNumber', req('eth_blockNumber')],
    ['wallet_getPermissions', req('wallet_getPermissions')],
    ['wallet_revokePermissions', req('wallet_revokePermissions', [{ eth_accounts: {} }])],
    [
      'personal_sign',
      req('personal_sign', ['0x68656c6c6f', '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266']),
    ],
    ['eth_subscribe (unsupported)', req('eth_subscribe', ['newHeads'])],
  ];

  return (
    <div className="flex gap-6 p-4">
      <section className="flex w-[420px] flex-col gap-3 text-sm">
        <h1 className="text-base font-semibold">Test dapp</h1>
        <div>
          <h2 className="font-medium">EIP-6963 wallets found</h2>
          <ul data-testid="wallets">
            {wallets.map((w) => (
              <li key={w.info.uuid} className="flex items-center gap-2">
                <img src={w.info.icon} alt="" width={16} height={16} />
                {w.info.name} <span className="text-xs text-muted">({w.info.rdns})</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {buttons.map(([label, fn]) => (
            <button
              key={label}
              className="rounded border border-border px-2 py-1 text-xs hover:bg-surface"
              onClick={() => void fn()}
            >
              {label}
            </button>
          ))}
        </div>
        <pre
          data-testid="log"
          className="h-[420px] overflow-auto rounded border border-border bg-surface p-2 text-[11px] leading-snug"
        >
          {log.join('\n')}
        </pre>
      </section>
      <section>
        <p className="mb-1 text-xs text-muted">wallet popup</p>
        <div className="h-[600px] w-[360px] border border-border">
          <App />
        </div>
      </section>
    </div>
  );
}

createRoot(document.getElementById('dapp')!).render(
  <StrictMode>
    <Dapp />
  </StrictMode>,
);
