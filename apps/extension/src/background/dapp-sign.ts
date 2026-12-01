/**
 * Dapp signing requests: eth_sendTransaction, personal_sign, eth_signTypedData_v3/v4.
 * Each one is validated, decoded into plain language, shown in the approval window, and
 * only signed after the user confirms. What gets signed is exactly what was shown.
 */
import {
  collectAddresses,
  decodePersonalMessage,
  decodeTransaction,
  decodeWithSignatures,
  describePersonalMessage,
  describeTransaction,
  describeTypedData,
  parseTypedData,
  toViemTypedData,
  typedDataChainId,
  typedMessageFields,
  TypedDataError,
  type DecodedCall,
  type DecodedParam,
  type DecodeResult,
  type Warning,
} from '@ananth-wallet/decoder';
import { network as getNetwork } from './network-registry';
import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem';
import { publicActionsL2 } from 'viem/op-stack';
import { maxTotalFee, sameSettings, toSettings, withFeeWarnings } from '../shared/fees';
import type { FeeContext } from '../shared/messages';
import { RpcErrors } from '../shared/provider-protocol';
import { requestApproval, type EditFees } from './approvals';
import { checkedFees } from './fee-input';
import { getSite } from './permissions';
import { labelAll, makeResolver } from './resolve';
import { ensureSelectorDb } from './selector-db';
import { lookupSignaturesOnline } from './online-lookup';
import { fail, paramsArray } from './rpc-errors';
import { publicClient } from './rpc';
import { SendError, shortError, signAndSend } from './send';
import { getKeyring, requireKeyring } from './session';
import { accountName, addActivity, getPrefs, sameAddress } from './store';

/** The account must be one this site was given access to. Works while locked. */
async function requirePermittedAccount(origin: string, from: unknown): Promise<Address> {
  if (typeof from !== 'string' || !isAddress(from, { strict: false })) {
    fail(RpcErrors.invalidParams('Missing or invalid "from" address'));
  }
  const site = await getSite(origin);
  const address = getAddress(from as string);
  if (!site || !site.accounts.some((a) => sameAddress(a, address))) {
    fail(RpcErrors.unauthorized(`This site is not connected to account ${address}`));
  }
  return address;
}

/** Your accounts with names, for labels. Falls back to the site's accounts while locked. */
async function ownAccounts(origin: string) {
  const k = await getKeyring();
  if (k) {
    const prefs = await getPrefs();
    return k
      .getAccounts()
      .map((a) => ({ address: a.address, name: accountName(prefs, a.address, a.index) }));
  }
  return ((await getSite(origin))?.accounts ?? []).map((address) => ({
    address,
    name: 'Your account',
  }));
}

function quantity(v: unknown, field: string): bigint | null {
  if (v === undefined || v === null) return null;
  try {
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
    if (typeof v === 'string' && isHex(v)) return BigInt(v);
  } catch {
    // fall through
  }
  return fail(RpcErrors.invalidParams(`Invalid ${field}: expected a hex quantity`));
}

function allAddresses(result: DecodeResult): Set<string> {
  const out = new Set<string>();
  const walkCall = (c: DecodedCall) => {
    out.add(c.to);
    collectAddresses(c.params, out);
    c.inner?.forEach(walkCall);
    c.steps?.forEach((s) => s.params && collectAddresses(s.params, out));
  };
  if (result.kind === 'call') walkCall(result.call);
  if (result.kind === 'unknown') out.add(result.to);
  return out;
}

const RANK = { danger: 0, warning: 1, info: 2 } as const;
const sortWarnings = (w: Warning[]) => [...w].sort((a, b) => RANK[a.level] - RANK[b.level]);

export async function sendTransaction(origin: string, params: unknown): Promise<Hex> {
  const [raw] = paramsArray(params);
  if (!raw || typeof raw !== 'object')
    fail(RpcErrors.invalidParams('Expected a transaction object'));
  const t = raw as Record<string, unknown>;

  const from = await requirePermittedAccount(origin, t.from);
  const { chainId } = await getPrefs();
  const requestedChain = quantity(t.chainId, 'chainId');
  if (requestedChain !== null && Number(requestedChain) !== chainId) {
    fail(
      RpcErrors.invalidParams(
        `Transaction is for chain ${requestedChain}, but the wallet is on chain ${chainId}`,
      ),
    );
  }
  let to: Address | null = null;
  if (t.to !== undefined && t.to !== null && t.to !== '') {
    if (typeof t.to !== 'string' || !isAddress(t.to, { strict: false }))
      fail(RpcErrors.invalidParams('Invalid "to" address'));
    to = getAddress(t.to as string);
  }
  const dataRaw = t.data ?? t.input;
  if (
    dataRaw !== undefined &&
    dataRaw !== null &&
    (typeof dataRaw !== 'string' || !isHex(dataRaw))
  ) {
    fail(RpcErrors.invalidParams('Invalid "data": expected hex'));
  }
  const data = dataRaw && dataRaw !== '0x' ? (dataRaw as Hex) : null;
  if (!to && !data) fail(RpcErrors.invalidParams('A transaction needs "to" or contract "data"'));
  const value = quantity(t.value, 'value') ?? 0n;
  const dappGas = quantity(t.gas ?? t.gasLimit, 'gas');

  const net = getNetwork(chainId);
  const client = publicClient(chainId);
  const extraWarnings: Warning[] = [];

  // Independent lookups run together; the approval window opens only after all of them.
  const [estimate, fees, balance, l1Fee, baseFee] = await Promise.all([
    client.estimateGas({ account: from, to: to ?? undefined, value, data: data ?? undefined }).then(
      (g) => ({ ok: true as const, gas: g }),
      (e: unknown) => ({ ok: false as const, error: shortError(e) }),
    ),
    client.estimateFeesPerGas(),
    client.getBalance({ address: from }),
    net.opStack && to
      ? client
          .extend(publicActionsL2())
          .estimateL1Fee({ account: from, to, value, data: data ?? undefined, chain: net.chain })
          .catch(() => null)
      : Promise.resolve(null),
    client.getBlock().then(
      (block) => block.baseFeePerGas,
      () => null,
    ),
    data ? ensureSelectorDb() : Promise.resolve(),
  ]);

  let gas: bigint;
  if (estimate.ok) {
    gas = dappGas ?? (data ? (estimate.gas * 12n) / 10n : estimate.gas);
  } else {
    if (dappGas === null)
      fail(RpcErrors.internal(`This transaction would fail: ${estimate.error}`));
    gas = dappGas!;
    extraWarnings.push({
      level: 'danger',
      message: `This transaction is likely to fail: ${estimate.error}`,
    });
  }

  const chosen = { gas, ...fees };
  const feeContext: FeeContext = {
    suggested: toSettings(chosen),
    estimatedGas: estimate.ok ? estimate.gas.toString() : null,
    baseFeePerGas: baseFee?.toString() ?? null,
    edited: false,
  };
  const balanceWarnings = (maxFee: bigint, have: bigint): Warning[] =>
    value + maxFee > have
      ? [
          {
            level: 'danger',
            message: `Not enough ${net.nativeCurrency.symbol} to cover the amount and network fee. The transaction will likely fail.`,
          },
        ]
      : [];

  const resolver = makeResolver(chainId, await ownAccounts(origin));
  let decoded = decodeTransaction({ chainId, to, data });
  if (
    decoded.kind === 'unknown' &&
    decoded.selector &&
    data &&
    to &&
    (await getPrefs()).onlineLookup
  ) {
    const online = decodeWithSignatures(
      chainId,
      to,
      data,
      await lookupSignaturesOnline(decoded.selector),
    );
    if (online) {
      decoded = { kind: 'call', call: online };
      extraWarnings.push({ level: 'info', message: 'Function name looked up online (Sourcify).' });
    }
  }
  const { summary, warnings } = await describeTransaction(
    decoded,
    { chainId, from, value, native: net.nativeCurrency },
    resolver,
    to,
  );
  const labels = await labelAll(resolver, [from, ...(to ? [to] : []), ...allAddresses(decoded)]);

  const otherWarnings = [...extraWarnings, ...warnings];
  const maxFee = maxTotalFee(chosen, l1Fee);

  // The user may change the fee while the request waits; everything else stays as built.
  const editFees: EditFees = async (settings, current) => {
    const edited = checkedFees(settings, (message) => new SendError(message));
    const have = await client.getBalance({ address: from });
    const most = maxTotalFee(edited, l1Fee);
    const context = {
      ...feeContext,
      edited: !sameSettings(toSettings(edited), feeContext.suggested),
    };
    return {
      ...current,
      ...toSettings(edited),
      maxFee: most.toString(),
      fees: context,
      warnings: withFeeWarnings(
        [...balanceWarnings(most, have), ...otherWarnings],
        edited,
        context,
      ),
    };
  };

  // Signing and broadcasting run as part of "Confirm", so a failure (e.g. insufficient
  // funds, nonce too low) shows in the approval window, not only in the dapp.
  return requestApproval(
    {
      type: 'transaction',
      origin,
      tx: {
        chainId,
        from,
        to,
        value: value.toString(),
        data,
        ...toSettings(chosen),
        maxFee: maxFee.toString(),
        l1Fee: l1Fee?.toString() ?? null,
        fees: feeContext,
        summary,
        warnings: withFeeWarnings(
          [...balanceWarnings(maxFee, balance), ...otherWarnings],
          chosen,
          feeContext,
        ),
        decoded,
        labels,
      },
    },
    async (_result, view) => {
      if (view.type !== 'transaction') throw new Error('Not a transaction request');
      await requirePermittedAccount(origin, from); // still connected, with this account
      // The fee as the user last saw it; the rest is what this request was built with.
      const { gas: gasLimit, maxFeePerGas, maxPriorityFeePerGas } = view.tx;
      const hash = await signAndSend({
        chainId,
        from,
        to,
        value: value.toString(),
        data,
        gas: gasLimit,
        maxFeePerGas,
        maxPriorityFeePerGas,
      });
      await addActivity({
        hash,
        chainId,
        from,
        recipient: to ?? from,
        asset: {
          symbol: net.nativeCurrency.symbol,
          decimals: net.nativeCurrency.decimals,
          address: null,
        },
        amount: value.toString(),
        status: 'pending',
        createdAt: Date.now(),
        summary,
        origin,
      });
      return hash;
    },
    editFees,
  );
}

export async function personalSign(origin: string, params: unknown): Promise<Hex> {
  let [message, address] = paramsArray(params);
  // Some dapps send [address, message]; accept that unambiguous case.
  if (
    typeof message === 'string' &&
    isAddress(message) &&
    typeof address === 'string' &&
    !isAddress(address)
  ) {
    [message, address] = [address, message];
  }
  if (typeof message !== 'string') fail(RpcErrors.invalidParams('Expected [message, address]'));
  const from = await requirePermittedAccount(origin, address);
  const { chainId } = await getPrefs();
  const msg = decodePersonalMessage(message as string);
  const { summary, warnings, siwe } = describePersonalMessage(msg, { origin, from, chainId });
  const labels = await labelAll(makeResolver(chainId, await ownAccounts(origin)), [from]);

  return requestApproval(
    {
      type: 'signMessage',
      origin,
      from,
      chainId,
      text: msg.text,
      raw: msg.raw,
      summary,
      warnings: sortWarnings(warnings),
      siwe,
      labels,
    },
    async () => {
      await requirePermittedAccount(origin, from);
      return (await requireKeyring()).getSigner(from).signMessage({ message: { raw: msg.raw } });
    },
  );
}

export async function signTypedData(origin: string, params: unknown): Promise<Hex> {
  const [address, raw] = paramsArray(params);
  const from = await requirePermittedAccount(origin, address);
  const { chainId } = await getPrefs();
  const net = getNetwork(chainId);

  let td;
  try {
    td = parseTypedData(raw);
  } catch (e) {
    if (e instanceof TypedDataError) fail(RpcErrors.invalidParams(e.message));
    throw e;
  }
  const tdChain = typedDataChainId(td!);
  if (tdChain !== null && tdChain !== chainId) {
    fail(
      RpcErrors.invalidParams(
        `Provided chainId ${tdChain} must match the active chainId ${chainId}`,
      ),
    );
  }

  const resolver = makeResolver(chainId, await ownAccounts(origin));
  const { summary, warnings } = await describeTypedData(
    td!,
    { chainId, from, native: net.nativeCurrency },
    resolver,
  );
  const fields: DecodedParam[] = typedMessageFields(td!);
  const domain: Record<string, string> = {};
  for (const [k, v] of Object.entries(td!.domain)) if (v !== undefined) domain[k] = String(v);
  const verifying =
    typeof td!.domain.verifyingContract === 'string' ? [td!.domain.verifyingContract] : [];
  const labels = await labelAll(resolver, [from, ...verifying, ...collectAddresses(fields)]);

  return requestApproval(
    {
      type: 'signTypedData',
      origin,
      from,
      chainId,
      primaryType: td!.primaryType,
      domain,
      fields,
      summary,
      warnings: sortWarnings(warnings),
      labels,
    },
    async () => {
      await requirePermittedAccount(origin, from);
      return (await requireKeyring()).getSigner(from).signTypedData(toViemTypedData(td!));
    },
  );
}
