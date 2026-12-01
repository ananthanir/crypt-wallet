import { explorerLink } from '@ananth-wallet/networks/links';
import { defaultTokens, impersonatedToken, type Token } from '@ananth-wallet/networks/tokens';
import { formatAmount } from '../../shared/format';
import { useNetwork } from '../../shared/networks-context';
import { Banner, Button, CopyAndExplore, DetailRow, FullAddress, Screen } from '../ui';
import { useAction, useWallet } from '../wallet';

/** Everything the wallet knows about one token, with the full contract address. */
export function TokenDetails({
  token,
  balance,
  onBack,
  onSend,
}: {
  token: Token;
  /** Base units, or null if the balance could not be read. */
  balance: string | null;
  onBack: () => void;
  onSend: () => void;
}) {
  const { run } = useWallet();
  const net = useNetwork(token.chainId);
  const { busy, error, act } = useAction();
  const builtIn = defaultTokens(token.chainId).some(
    (t) => t.address.toLowerCase() === token.address.toLowerCase(),
  );
  const copycat = impersonatedToken(token.chainId, token.address, token.symbol);
  const url = explorerLink(net.explorerUrl, 'address', token.address);

  return (
    <Screen
      title={token.symbol}
      subtitle={token.name}
      onBack={onBack}
      footer={
        <>
          {!builtIn && (
            <Button
              variant="secondary"
              className="flex-1"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await run('token:remove', { chainId: token.chainId, address: token.address });
                  onBack();
                })
              }
            >
              Remove
            </Button>
          )}
          <Button className="flex-1" onClick={onSend}>
            Send {token.symbol}
          </Button>
        </>
      }
    >
      {copycat && (
        <Banner tone="warning">
          {copycat.real
            ? `This is not the real ${copycat.symbol} on ${net.name}. The real one is ${copycat.real}.`
            : `This wallet has no verified ${copycat.symbol} on ${net.name}, so it cannot confirm this is the real one.`}{' '}
          Anyone can create a token with any name.
        </Banner>
      )}
      {error && <Banner tone="danger">{error}</Banner>}

      <div className="flex items-baseline justify-between gap-3 rounded-xl bg-bg px-4 py-3">
        <p className="text-sm text-muted">Your balance</p>
        <p className="text-xl font-semibold tabular-nums">
          {balance === null ? '—' : formatAmount(BigInt(balance), token.decimals)}{' '}
          <span className="text-muted">{token.symbol}</span>
        </p>
      </div>

      <div className="divide-y divide-border rounded-xl bg-bg">
        <DetailRow label="Decimals">{token.decimals}</DetailRow>
        <DetailRow label="Network">
          {net.name} <span className="text-muted">(chain {token.chainId})</span>
        </DetailRow>
        <DetailRow label="Source">{builtIn ? 'Built into the wallet' : 'Added by you'}</DetailRow>
        <div className="flex flex-col gap-1.5 px-4 py-2 text-sm">
          <span className="text-muted">Contract address</span>
          <FullAddress address={token.address} size="text-[11px]" />
          <CopyAndExplore text={token.address} copyLabel="Copy address" url={url} />
        </div>
      </div>
    </Screen>
  );
}
