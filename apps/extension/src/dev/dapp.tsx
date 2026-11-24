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
import {
  concatHex,
  encodeAbiParameters,
  encodeFunctionData,
  erc20Abi,
  maxUint256,
  parseAbi,
  parseAbiParameters,
  toHex,
} from 'viem';
import { ERC20_FIXED_SUPPLY_BYTECODE } from './fixtures/erc20-fixed-supply';
import { createRoot, type Root } from 'react-dom/client';
import { App } from '../popup/App';
import { ApprovalApp } from '../approval/ApprovalApp';
import '../popup/styles.css';
import { call } from '../shared/messages';
import { grantSite } from '../background/permissions';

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
  const [localToken, setLocalToken] = useState<`0x${string}` | null>(null);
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

  // Test fixtures (public Anvil account #0 is the connected account in the harness).
  const ME = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
  const BOB = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const V2_ROUTER = '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D';
  const approve = (spender: string) =>
    encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [spender as `0x${string}`, maxUint256],
    });
  const siwe = (domain: string) =>
    toHex(
      `${domain} wants you to sign in with your Ethereum account:\n${ME}\n\nSign in.\n\nURI: https://${domain}\nVersion: 1\nChain ID: 1\nNonce: 12345678\nIssued At: 2026-11-24T00:00:00Z`,
    );
  const permit = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      Permit: [
        { name: 'owner', type: 'address' },
        { name: 'spender', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'Permit',
    domain: { name: 'USD Coin', version: '2', chainId: 1, verifyingContract: USDC },
    message: {
      owner: ME,
      spender: BOB,
      value: maxUint256.toString(),
      nonce: 0,
      deadline: 1893456000,
    },
  };

  /** EIP-3085 params for Gnosis Chain (chain 100), with overrides for negative tests. */
  const gnosis = (over: Record<string, unknown>) => ({
    chainId: '0x64',
    chainName: 'Gnosis',
    nativeCurrency: { name: 'xDAI', symbol: 'XDAI', decimals: 18 },
    rpcUrls: ['https://rpc.gnosischain.com'],
    blockExplorerUrls: ['https://gnosisscan.io'],
    ...over,
  });

  // --- Local chain tests (any local node, e.g. chain 1337 on 127.0.0.1:8545) ---------------
  const tokenAbi = parseAbi([
    'function transfer(address to, uint256 amount) returns (bool)',
    'function approve(address spender, uint256 amount) returns (bool)',
    'function balanceOf(address) view returns (uint256)',
  ]);
  const ONE = 10n ** 18n;
  const sendTx = async (label: string, tx: Record<string, unknown>) => {
    if (!provider) return null;
    add(`→ ${label}`);
    try {
      const hash = (await provider.request({
        method: 'eth_sendTransaction',
        params: [{ from: ME, ...tx }],
      })) as string;
      add(`← ${label}: tx ${hash.slice(0, 18)}…`);
      for (let i = 0; i < 30; i++) {
        const r = (await provider.request({
          method: 'eth_getTransactionReceipt',
          params: [hash],
        })) as {
          status: string;
          contractAddress: string | null;
          gasUsed: string;
        } | null;
        if (r) {
          add(
            `  receipt: status ${r.status === '0x1' ? 'SUCCESS' : 'REVERTED'}, gasUsed ${BigInt(r.gasUsed)}${r.contractAddress ? `, contract ${r.contractAddress}` : ''}`,
          );
          return r;
        }
        await new Promise((res) => setTimeout(res, 500));
      }
      add('  receipt: not mined after 15 s');
    } catch (e) {
      const err = e as { code?: number; message?: string };
      add(`✗ ${label} [${err.code}] ${err.message}`);
    }
    return null;
  };
  const readTokenBalance = async (who: string) => {
    if (!provider || !localToken) return;
    const data = encodeFunctionData({
      abi: tokenAbi,
      functionName: 'balanceOf',
      args: [who as `0x${string}`],
    });
    const raw = (await provider.request({
      method: 'eth_call',
      params: [{ to: localToken, data }, 'latest'],
    })) as string;
    add(`TST balance of ${who.slice(0, 6)}…: ${Number(BigInt(raw) / 10n ** 16n) / 100}`);
  };

  const localButtons: [string, () => Promise<unknown>][] = [
    [
      'local: deploy TST token (1,000,000)',
      async () => {
        const args = encodeAbiParameters(parseAbiParameters('string, string, uint256, address'), [
          'Test Token',
          'TST',
          1_000_000n * ONE,
          ME,
        ]);
        const r = await sendTx('deploy TST', {
          data: concatHex([ERC20_FIXED_SUPPLY_BYTECODE, args]),
        });
        if (r?.contractAddress) setLocalToken(r.contractAddress as `0x${string}`);
      },
    ],
    ['local: send 0.5 to Account 2', () => sendTx('send 0.5', { to: BOB, value: toHex(ONE / 2n) })],
    [
      'local: transfer 250 TST → Account 2',
      () =>
        sendTx('transfer TST', {
          to: localToken,
          data: encodeFunctionData({
            abi: tokenAbi,
            functionName: 'transfer',
            args: [BOB, 250n * ONE],
          }),
        }),
    ],
    [
      'local: approve 100 TST → Account 2',
      () =>
        sendTx('approve TST', {
          to: localToken,
          data: encodeFunctionData({
            abi: tokenAbi,
            functionName: 'approve',
            args: [BOB, 100n * ONE],
          }),
        }),
    ],
    [
      'local: revoke TST approval',
      () =>
        sendTx('revoke TST', {
          to: localToken,
          data: encodeFunctionData({ abi: tokenAbi, functionName: 'approve', args: [BOB, 0n] }),
        }),
    ],
    [
      'local: transfer 10M TST (reverts)',
      () =>
        sendTx('transfer too much', {
          to: localToken,
          gas: '0x30000',
          data: encodeFunctionData({
            abi: tokenAbi,
            functionName: 'transfer',
            args: [BOB, 10_000_000n * ONE],
          }),
        }),
    ],
    [
      'local: TST balances',
      async () => {
        await readTokenBalance(ME);
        await readTokenBalance(BOB);
      },
    ],
  ];

  const buttons: [string, () => Promise<void>][] = [
    ['eth_requestAccounts', req('eth_requestAccounts')],
    ['eth_accounts', req('eth_accounts')],
    ['eth_chainId', req('eth_chainId')],
    ['switch → Base', req('wallet_switchEthereumChain', [{ chainId: '0x2105' }])],
    ['switch → 0x999 (unknown)', req('wallet_switchEthereumChain', [{ chainId: '0x999' }])],
    ['add chain: Gnosis', req('wallet_addEthereumChain', [gnosis({})])],
    [
      'add chain: Gnosis labelled "ETH"',
      req('wallet_addEthereumChain', [
        gnosis({ nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 } }),
      ]),
    ],
    [
      'add chain: RPC for wrong chain',
      req('wallet_addEthereumChain', [gnosis({ chainId: '0x99999' })]),
    ],
    [
      'add chain: localhost RPC',
      req('wallet_addEthereumChain', [
        gnosis({ chainId: '0x7a69', rpcUrls: ['http://127.0.0.1:8545'] }),
      ]),
    ],
    ['eth_blockNumber', req('eth_blockNumber')],
    ['wallet_getPermissions', req('wallet_getPermissions')],
    ['wallet_revokePermissions', req('wallet_revokePermissions', [{ eth_accounts: {} }])],
    [
      'tx: approve USDC → Uniswap (unlimited)',
      req('eth_sendTransaction', [{ from: ME, to: USDC, data: approve(V2_ROUTER) }]),
    ],
    [
      'tx: approve USDC → personal account',
      req('eth_sendTransaction', [{ from: ME, to: USDC, data: approve(BOB) }]),
    ],
    [
      'tx: send 0.01 ETH',
      req('eth_sendTransaction', [{ from: ME, to: BOB, value: '0x2386f26fc10000' }]),
    ],
    [
      'tx: Aave supply (selector DB)',
      req('eth_sendTransaction', [
        {
          from: ME,
          to: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', // Aave v3 Pool (mainnet), not in bundled ABIs
          data: encodeFunctionData({
            abi: parseAbi([
              'function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)',
            ]),
            args: [USDC, 1_000_000n, ME, 0],
          }),
          gas: '0x40000', // the test account has no USDC, so estimation would revert
        },
      ]),
    ],
    ['personal_sign "hello"', req('personal_sign', [toHex('hello'), ME])],
    ['personal_sign SIWE (wrong domain)', req('personal_sign', [siwe('app.uniswap.org'), ME])],
    ['signTypedData_v4 permit', req('eth_signTypedData_v4', [ME, JSON.stringify(permit)])],
    ['eth_sign (disabled)', req('eth_sign', [ME, `0x${'ab'.repeat(32)}`])],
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
        <div className="flex flex-col gap-1.5 rounded border border-border p-2">
          <p className="text-xs font-medium">
            Local chain {localToken ? `· TST at ${localToken}` : '· deploy TST first'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {localButtons.map(([label, fn]) => (
              <button
                key={label}
                className="rounded border border-border px-2 py-1 text-xs hover:bg-surface"
                onClick={() => void fn()}
              >
                {label}
              </button>
            ))}
          </div>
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

// `?setup=1`: import the PUBLIC Anvil test wallet and connect this page, to skip clicking
// through onboarding after every reload. Dev harness only; never ship this.
// Skipped if a wallet already exists (e.g. after a hot reload that keeps in-memory storage).
if (
  new URLSearchParams(location.search).has('setup') &&
  !(await call('state:get', null)).initialized
) {
  await call('onboarding:create', {
    mnemonic: 'test test test test test test test test test test test junk',
    password: 'devtest-pass-123',
  });
  await grantSite(location.origin, ['0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266']);
}

createRoot(document.getElementById('dapp')!).render(
  <StrictMode>
    <Dapp />
  </StrictMode>,
);
