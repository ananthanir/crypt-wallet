import { describe, expect, it } from 'vitest';
import {
  concatHex,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  maxUint256,
  parseAbi,
  parseAbiParameters,
  parseEther,
  toHex,
  type Address,
  type Hex,
} from 'viem';
import {
  ERC20_ABI,
  ERC721_ABI,
  UNISWAP_SWAP_ROUTER02_ABI,
  UNISWAP_V2_ROUTER_ABI,
  UNIVERSAL_ROUTER_ABI,
} from './abis';
import {
  decodePersonalMessage,
  decodeTransaction,
  describePersonalMessage,
  describeTransaction,
  describeTypedData,
  hasHiddenChars,
  isContractCode,
  parseTypedData,
  revealHidden,
  selectorCount,
  typedMessageFields,
  type Resolver,
  type TokenInfo,
} from './index';
import { CONTRACT_BALANCE, UR_MSG_SENDER } from './universal-router';

const ME: Address = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const BOB: Address = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const USDC: Address = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const WETH: Address = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const NFT: Address = '0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D';
const V2_ROUTER: Address = '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D';
const ROUTER02: Address = '0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45';
const UNIVERSAL: Address = '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD';
const PERMIT2: Address = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
const UNKNOWN: Address = '0x1111111111111111111111111111111111111111';

const tokens: Record<string, TokenInfo> = {
  [USDC.toLowerCase()]: { kind: 'erc20', symbol: 'USDC', decimals: 6 },
  [WETH.toLowerCase()]: { kind: 'erc20', symbol: 'WETH', decimals: 18 },
  [NFT.toLowerCase()]: { kind: 'nft', standard: 'erc721', name: 'BoredApeYachtClub' },
  [UNKNOWN.toLowerCase()]: {
    kind: 'erc20',
    symbol: 'USDC',
    decimals: 6,
    impersonates: { symbol: 'USDC', real: USDC },
  },
};
const labels: Record<string, string> = {
  [V2_ROUTER.toLowerCase()]: 'Uniswap V2 Router',
  [ROUTER02.toLowerCase()]: 'Uniswap SwapRouter02',
  [UNIVERSAL.toLowerCase()]: 'Uniswap Universal Router',
};
const contracts = new Set(
  [USDC, WETH, NFT, V2_ROUTER, ROUTER02, UNIVERSAL, PERMIT2, UNKNOWN].map((a) => a.toLowerCase()),
);

const resolver: Resolver = {
  token: async (a) => tokens[a.toLowerCase()] ?? null,
  label: async (a) => labels[a.toLowerCase()] ?? null,
  isContract: async (a) => contracts.has(a.toLowerCase()),
};
const native = { symbol: 'ETH', decimals: 18 };

async function describe1(to: Address | null, data: Hex | null, value = 0n) {
  const result = decodeTransaction({ chainId: 1, to, data });
  const desc = await describeTransaction(
    result,
    { chainId: 1, from: ME, value, native },
    resolver,
    to,
  );
  return { result, ...desc, levels: desc.warnings.map((w) => w.level) };
}

describe('token standards', () => {
  it('ERC-20 transfer', async () => {
    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'transfer',
      args: [BOB, 1_500_000n],
    });
    const r = await describe1(USDC, data);
    expect(r.result.kind === 'call' && r.result.call.confidence).toBe('standard');
    expect(r.summary).toBe('Send 1.5 USDC to 0x7099…79C8');
    expect(r.warnings).toEqual([]);
  });

  it('a token copying a well-known symbol gets a copycat warning', async () => {
    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'transfer',
      args: [BOB, 1_500_000n],
    });
    const r = await describe1(UNKNOWN, data);
    expect(r.summary).toBe('Send 1.5 USDC to 0x7099…79C8');
    expect(r.levels).toEqual(['warning']);
    expect(r.warnings[0]!.message).toMatch(/not the real USDC/);
  });

  it('unlimited approve to a router: warning, not danger', async () => {
    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [V2_ROUTER, maxUint256],
    });
    const r = await describe1(USDC, data);
    expect(r.summary).toBe('Allow Uniswap V2 Router to spend unlimited USDC');
    expect(r.levels).toEqual(['warning']);
  });

  it('approve to a personal account is flagged as danger', async () => {
    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [BOB, 5_000_000n],
    });
    const r = await describe1(USDC, data);
    expect(r.summary).toBe('Allow 0x7099…79C8 to spend 5 USDC');
    expect(r.levels).toContain('danger');
  });

  it('approve to another account in this wallet is info, not danger', async () => {
    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [BOB, 5_000_000n],
    });
    const own: Resolver = {
      ...resolver,
      isOwnAccount: (a) => a.toLowerCase() === BOB.toLowerCase(),
    };
    const result = decodeTransaction({ chainId: 1, to: USDC, data });
    const d = await describeTransaction(
      result,
      { chainId: 1, from: ME, value: 0n, native },
      own,
      USDC,
    );
    expect(d.warnings.map((w) => w.level)).toEqual(['info']);
    expect(d.warnings[0]!.message).toMatch(/another account in this wallet/);
  });

  it('swap output to another account in this wallet is not flagged', async () => {
    const data = encodeFunctionData({
      abi: UNISWAP_V2_ROUTER_ABI,
      functionName: 'swapExactETHForTokens',
      args: [100_000_000n, [WETH, USDC], BOB, 2_000_000_000n],
    });
    const own: Resolver = {
      ...resolver,
      isOwnAccount: (a) => a.toLowerCase() === BOB.toLowerCase(),
    };
    const result = decodeTransaction({ chainId: 1, to: V2_ROUTER, data });
    const d = await describeTransaction(
      result,
      { chainId: 1, from: ME, value: 10n ** 18n, native },
      own,
      V2_ROUTER,
    );
    expect(d.warnings.map((w) => w.level)).not.toContain('danger');
  });

  it('approve 0 is a revoke', async () => {
    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'approve',
      args: [V2_ROUTER, 0n],
    });
    expect((await describe1(USDC, data)).summary).toBe(
      "Remove Uniswap V2 Router's permission to spend your USDC",
    );
  });

  it('sending tokens to the token contract itself is danger', async () => {
    const data = encodeFunctionData({ abi: ERC20_ABI, functionName: 'transfer', args: [USDC, 1n] });
    expect((await describe1(USDC, data)).levels).toContain('danger');
  });

  it('setApprovalForAll is danger and names the collection', async () => {
    const data = encodeFunctionData({
      abi: ERC721_ABI,
      functionName: 'setApprovalForAll',
      args: [UNKNOWN, true],
    });
    const r = await describe1(NFT, data);
    expect(r.summary).toBe('Give 0x1111…1111 control of all your BoredApeYachtClub items');
    expect(r.levels[0]).toBe('danger');
  });

  it('tolerates trailing bytes on standard calls but not on guesses', () => {
    const data = concatHex([
      encodeFunctionData({ abi: ERC20_ABI, functionName: 'transfer', args: [BOB, 1n] }),
      '0xdeadbeef',
    ]);
    const r = decodeTransaction({ chainId: 1, to: USDC, data });
    expect(r.kind === 'call' && r.call.functionName).toBe('transfer');
  });

  it('truncated calldata is not decoded', () => {
    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'transfer',
      args: [BOB, 1n],
    }).slice(0, 50) as Hex;
    expect(decodeTransaction({ chainId: 1, to: USDC, data }).kind).toBe('unknown');
  });
});

describe('known contracts', () => {
  it('Uniswap v2 swap with ETH, output to someone else is danger', async () => {
    const data = encodeFunctionData({
      abi: UNISWAP_V2_ROUTER_ABI,
      functionName: 'swapExactETHForTokens',
      args: [100_000_000n, [WETH, USDC], BOB, 2_000_000_000n],
    });
    const r = await describe1(V2_ROUTER, data, parseEther('1'));
    expect(r.result.kind === 'call' && r.result.call.confidence).toBe('verified');
    expect(r.summary).toBe('Swap 1 ETH for at least 100 USDC');
    expect(r.warnings[0]).toMatchObject({ level: 'danger' });
  });

  it('SwapRouter02 multicall decodes inner swap + unwrap', async () => {
    const swap = encodeFunctionData({
      abi: UNISWAP_SWAP_ROUTER02_ABI,
      functionName: 'exactInputSingle',
      args: [
        {
          tokenIn: USDC,
          tokenOut: WETH,
          fee: 500,
          recipient: ROUTER02,
          amountIn: 2_000_000_000n,
          amountOutMinimum: parseEther('0.5'),
          sqrtPriceLimitX96: 0n,
        },
      ],
    });
    const unwrap = encodeFunctionData({
      abi: UNISWAP_SWAP_ROUTER02_ABI,
      functionName: 'unwrapWETH9',
      args: [parseEther('0.5'), ME],
    });
    const data = encodeFunctionData({
      abi: UNISWAP_SWAP_ROUTER02_ABI,
      functionName: 'multicall',
      args: [2_000_000_000n, [swap, unwrap]],
    });
    const r = await describe1(ROUTER02, data);
    if (r.result.kind !== 'call') throw new Error('not decoded');
    expect(r.result.call.inner?.map((c) => c.functionName)).toEqual([
      'exactInputSingle',
      'unwrapWETH9',
    ]);
    expect(r.summary).toBe('1) Swap 2,000 USDC for at least 0.5 WETH; 2) Unwrap to ETH');
    // The swap pays the router, which then unwraps to you: not a third-party recipient.
    expect(r.levels).not.toContain('danger');
  });

  it('SwapRouter02 unwrap to a third party is danger', async () => {
    const unwrap = encodeFunctionData({
      abi: UNISWAP_SWAP_ROUTER02_ABI,
      functionName: 'unwrapWETH9',
      args: [1n, BOB],
    });
    expect((await describe1(ROUTER02, unwrap)).levels).toContain('danger');
  });

  it('Universal Router: wrap ETH + v3 swap, output to you', async () => {
    const wrap = encodeAbiParameters(parseAbiParameters('address recipient, uint256 amountMin'), [
      '0x0000000000000000000000000000000000000002',
      parseEther('1'),
    ]);
    const path = encodePacked(['address', 'uint24', 'address'], [WETH, 500, USDC]);
    const swap = encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool payerIsUser',
      ),
      [UR_MSG_SENDER, CONTRACT_BALANCE, 3_000_000_000n, path, false],
    );
    const data = encodeFunctionData({
      abi: UNIVERSAL_ROUTER_ABI,
      functionName: 'execute',
      args: ['0x0b00', [wrap, swap], 2_000_000_000n],
    });
    const r = await describe1(UNIVERSAL, data, parseEther('1'));
    if (r.result.kind !== 'call') throw new Error('not decoded');
    expect(r.result.call.steps?.map((s) => s.name)).toEqual(['WRAP_ETH', 'V3_SWAP_EXACT_IN']);
    expect(r.summary).toBe('Swap 1 ETH for at least 3,000 USDC');
    expect(r.levels).not.toContain('danger');
  });
});

describe('fallbacks', () => {
  it('guessed from the selector index carries an info warning', async () => {
    const data = encodeFunctionData({
      abi: parseAbi(['function mint(address to, uint256 amount)']),
      args: [ME, 5n],
    });
    const r = await describe1(UNKNOWN, data);
    expect(r.result.kind === 'call' && r.result.call.confidence).toBe('guessed');
    expect(r.summary).toBe('Call mint on 0x1111…1111');
    expect(r.levels).toEqual(['info']);
  });

  it('unknown selector', async () => {
    const r = await describe1(
      UNKNOWN,
      '0x12345678000000000000000000000000000000000000000000000000000000000000002a',
      parseEther('0.1'),
    );
    expect(r.result.kind).toBe('unknown');
    expect(r.summary).toBe('Call an unknown function on 0x1111…1111, and send 0.1 ETH');
    expect(r.levels).toEqual(['warning']);
  });

  it('plain ETH transfer and deploy', async () => {
    expect((await describe1(BOB, null, parseEther('0.25'))).summary).toBe(
      'Send 0.25 ETH to 0x7099…79C8',
    );
    expect((await describe1(null, '0x60806040')).summary).toBe('Deploy a new contract (4 bytes)');
  });

  it('treats an EIP-7702 delegated account as a personal account', () => {
    expect(isContractCode('0xef01008a67b5020ee254ef48e3b6a04927f39baf7e408a')).toBe(false);
    expect(isContractCode('0x')).toBe(false);
    expect(isContractCode('0x6080604052')).toBe(true);
    expect(isContractCode('0xef01008a67b5020ee254ef48e3b6a04927f39baf7e408a00')).toBe(true);
  });

  it('has a usable starter selector index', () => {
    expect(selectorCount()).toBeGreaterThan(50);
  });
});

describe('typed data', () => {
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
    domain: { name: 'USD Coin', version: '2', chainId: '1', verifyingContract: USDC },
    message: {
      owner: ME,
      spender: BOB,
      value: maxUint256.toString(),
      nonce: '0',
      deadline: '1893456000',
    },
  };

  it('recognises an ERC-2612 permit to a personal account as dangerous', async () => {
    const td = parseTypedData(JSON.stringify(permit));
    const d = await describeTypedData(td, { chainId: 1, from: ME, native }, resolver);
    expect(d.summary).toBe('Allow 0x7099…79C8 to spend unlimited USDC until 2030-01-01 00:00 UTC');
    expect(d.warnings.map((w) => w.level)).toContain('danger');
    expect(typedMessageFields(td).map((f) => f.name)).toEqual([
      'owner',
      'spender',
      'value',
      'nonce',
      'deadline',
    ]);
  });

  it('flags hidden characters in typed data text', async () => {
    const zw = String.fromCodePoint(0x200b);
    const td = parseTypedData({ ...permit, domain: { ...permit.domain, name: `USD${zw} Coin` } });
    const d = await describeTypedData(td, { chainId: 1, from: ME, native }, resolver);
    expect(d.warnings.some((w) => w.level === 'danger' && /hidden/.test(w.message))).toBe(true);
  });

  it('warns when a signature names no network (replayable on other chains)', async () => {
    const { chainId: _omit, ...domain } = permit.domain;
    void _omit;
    const EIP712Domain = permit.types.EIP712Domain.filter((f) => f.name !== 'chainId');
    const td = parseTypedData({ ...permit, types: { ...permit.types, EIP712Domain }, domain });
    const d = await describeTypedData(td, { chainId: 1, from: ME, native }, resolver);
    expect(d.warnings.some((w) => /does not name a network/.test(w.message))).toBe(true);
  });

  it('flags a chain mismatch', async () => {
    const td = parseTypedData({ ...permit, domain: { ...permit.domain, chainId: 8453 } });
    const d = await describeTypedData(td, { chainId: 1, from: ME, native }, resolver);
    expect(d.warnings[0]!.message).toMatch(/chain 8453/);
  });

  it('describes a Permit2 PermitSingle', async () => {
    const td = parseTypedData({
      types: {
        PermitSingle: [
          { name: 'details', type: 'PermitDetails' },
          { name: 'spender', type: 'address' },
          { name: 'sigDeadline', type: 'uint256' },
        ],
        PermitDetails: [
          { name: 'token', type: 'address' },
          { name: 'amount', type: 'uint160' },
          { name: 'expiration', type: 'uint48' },
          { name: 'nonce', type: 'uint48' },
        ],
      },
      primaryType: 'PermitSingle',
      domain: { name: 'Permit2', chainId: 1, verifyingContract: PERMIT2 },
      message: {
        details: { token: USDC, amount: '25000000', expiration: '1893456000', nonce: '0' },
        spender: UNIVERSAL,
        sigDeadline: '1893456000',
      },
    });
    const d = await describeTypedData(td, { chainId: 1, from: ME, native }, resolver);
    expect(d.summary).toBe(
      'Allow Uniswap Universal Router to spend 25 USDC until 2030-01-01 00:00 UTC through Permit2',
    );
  });

  it('rejects malformed typed data', () => {
    expect(() => parseTypedData('{nope')).toThrow(/JSON/);
    expect(() => parseTypedData({ ...permit, primaryType: 'Missing' })).toThrow(/primaryType/);
    expect(() =>
      parseTypedData({ ...permit, message: { ...permit.message, spender: 'not-an-address' } }),
    ).toThrow(/Invalid/);
  });

  it('refuses a domain whose shown fields differ from the signed ones', () => {
    const nameOnly = { ...permit.types, EIP712Domain: [{ name: 'name', type: 'string' }] };
    // chainId and verifyingContract would be shown but not signed.
    expect(() => parseTypedData({ ...permit, types: nameOnly })).toThrow(/exactly the fields/);
    // Declared but missing from the domain.
    const { verifyingContract: _v, ...noContract } = permit.domain;
    void _v;
    expect(() => parseTypedData({ ...permit, domain: noContract })).toThrow(/exactly the fields/);
    // Non-standard type, duplicate, or a field EIP-712 doesn't define.
    const badType = permit.types.EIP712Domain.map((f) =>
      f.name === 'chainId' ? { ...f, type: 'string' } : f,
    );
    expect(() =>
      parseTypedData({ ...permit, types: { ...permit.types, EIP712Domain: badType } }),
    ).toThrow(/not a standard/);
    const dup = [...permit.types.EIP712Domain, { name: 'name', type: 'string' }];
    expect(() =>
      parseTypedData({ ...permit, types: { ...permit.types, EIP712Domain: dup } }),
    ).toThrow(/exactly the fields/);
    expect(() => parseTypedData({ ...permit, domain: { ...permit.domain, app: 'x' } })).toThrow(
      /Unsupported domain field "app"/,
    );
    // Without EIP712Domain only standard fields are allowed (viem signs those it finds).
    const { EIP712Domain: _d, ...withoutDomainType } = permit.types;
    void _d;
    expect(() => parseTypedData({ ...permit, types: withoutDomainType })).not.toThrow();
  });
});

describe('personal_sign', () => {
  const siwe = (domain: string) =>
    toHex(
      `${domain} wants you to sign in with your Ethereum account:\n${ME}\n\nSign in to the app.\n\nURI: https://${domain}\nVersion: 1\nChain ID: 1\nNonce: abc12345\nIssued At: 2026-11-24T00:00:00Z`,
    );

  it('decodes readable hex text', () => {
    expect(decodePersonalMessage(toHex('hello')).text).toBe('hello');
  });

  it('SIWE from the matching site is fine', () => {
    const d = describePersonalMessage(decodePersonalMessage(siwe('app.example')), {
      origin: 'https://app.example',
      from: ME,
      chainId: 1,
    });
    expect(d.summary).toBe('Sign in to app.example');
    expect(d.warnings).toEqual([]);
  });

  it('SIWE for a different domain is danger (phishing)', () => {
    const d = describePersonalMessage(decodePersonalMessage(siwe('app.example')), {
      origin: 'https://app-example.evil',
      from: ME,
      chainId: 1,
    });
    expect(d.warnings[0]!.level).toBe('danger');
  });

  it('hidden or direction-changing characters are danger, and shown as markers', () => {
    const rlo = String.fromCodePoint(0x202e);
    const d = describePersonalMessage(decodePersonalMessage(toHex(`Pay ${rlo}001 USDC`)), {
      origin: 'https://x.example',
      from: ME,
      chainId: 1,
    });
    expect(d.warnings[0]!.level).toBe('danger');
    expect(revealHidden(`Pay ${rlo}001`)).toBe('Pay [U+202E]001');
    expect(hasHiddenChars('line one\nline two\ttabbed\r\n')).toBe(false);
  });

  it('a malformed sign-in message is danger (its site cannot be checked)', () => {
    const text = `app.example  wants you to sign in with your Ethereum account:\n${ME}`;
    const d = describePersonalMessage(decodePersonalMessage(toHex(text)), {
      origin: 'https://evil.example',
      from: ME,
      chainId: 1,
    });
    expect(d.siwe).toBeNull();
    expect(d.warnings.map((w) => w.level)).toContain('danger');
  });

  it('a raw 32-byte hash is danger', () => {
    const d = describePersonalMessage(decodePersonalMessage(`0x${'ab'.repeat(32)}`), {
      origin: 'https://x.example',
      from: ME,
      chainId: 1,
    });
    expect(d.warnings[0]!.level).toBe('danger');
  });
});
