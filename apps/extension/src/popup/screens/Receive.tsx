import { explorerLink } from '@ananth-wallet/networks';
import { useNetwork } from '../../shared/networks-context';
import { Banner, CopyButton, FullAddress, QrCode, Screen } from '../ui';
import { useWallet } from '../wallet';

export function Receive({ onBack }: { onBack: () => void }) {
  const { state } = useWallet();
  const account =
    state.accounts.find((a) => a.address === state.prefs.selectedAddress) ?? state.accounts[0]!;
  const net = useNetwork(state.prefs.chainId);
  const url = explorerLink(net.explorerUrl, 'address', account.address);

  return (
    <Screen title={`Receive · ${account.name}`} onBack={onBack}>
      <div className="flex flex-col items-center gap-4">
        <QrCode value={account.address} />
        <div className="w-full rounded-md border border-border bg-surface p-3">
          <FullAddress address={account.address} />
        </div>
        <CopyButton text={account.address} label="Copy address" />
        <Banner tone="info">
          This address is the same on every EVM network. Make sure the sender uses{' '}
          <strong>{net.name}</strong>, or switch network to see funds sent elsewhere.
        </Banner>
        {url && (
          <a
            className="text-sm text-accent hover:underline"
            href={url}
            target="_blank"
            rel="noreferrer noopener"
          >
            View in block explorer
          </a>
        )}
      </div>
    </Screen>
  );
}
