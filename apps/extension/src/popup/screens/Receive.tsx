import { explorerLink } from '@ananth-wallet/networks/links';
import { useNetwork } from '../../shared/networks-context';
import { Banner, CopyAndExplore, FullAddress, QrCode, Screen } from '../ui';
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
        <div className="flex w-full flex-col gap-1.5 rounded-xl bg-bg px-3 py-2">
          <FullAddress address={account.address} size="text-[11px]" />
          <CopyAndExplore text={account.address} copyLabel="Copy address" url={url} />
        </div>
        <Banner tone="info">
          This address is the same on every EVM network. Make sure the sender uses{' '}
          <strong>{net.name}</strong>, or switch network to see funds sent elsewhere.
        </Banner>
      </div>
    </Screen>
  );
}
