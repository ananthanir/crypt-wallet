import { impersonatedToken, type Token } from '@ananth-wallet/networks/tokens';
import { useNetwork } from '../../shared/networks-context';
import { useState } from 'react';
import { Banner, Button, Field, FullAddress, Input, Screen } from '../ui';
import { useAction, useWallet } from '../wallet';

export function AddToken({ onBack }: { onBack: () => void }) {
  const { state, run } = useWallet();
  const chainId = state.prefs.chainId;
  const net = useNetwork(chainId);
  const [address, setAddress] = useState('');
  const [found, setFound] = useState<Token | null>(null);
  const { busy, error, act } = useAction();

  const copycat = found && impersonatedToken(chainId, found.address, found.symbol);

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        void act(async () => {
          if (!found) setFound(await run('token:lookup', { chainId, address }));
          else {
            await run('token:add', { chainId, address: found.address });
            onBack();
          }
        });
      }}
    >
      <Screen
        title={`Add token on ${net.name}`}
        onBack={onBack}
        footer={
          <Button type="submit" className="flex-1" disabled={busy || !address.trim()}>
            {found ? 'Add token' : busy ? 'Looking up…' : 'Look up'}
          </Button>
        }
      >
        <Field label="Token contract address">
          <Input
            autoFocus
            spellCheck={false}
            autoComplete="off"
            placeholder="0x…"
            className="font-mono text-xs"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setFound(null);
            }}
          />
        </Field>
        {found && (
          <div className="flex flex-col gap-1 rounded-xl border border-border bg-bg p-3 text-sm">
            <p>
              <strong>{found.symbol}</strong> · {found.name}
            </p>
            <p className="text-xs text-muted">{found.decimals} decimals</p>
            <FullAddress address={found.address} />
          </div>
        )}
        {copycat && (
          <Banner tone="warning">
            {copycat.real
              ? `This is not the real ${copycat.symbol} on ${net.name}.`
              : `This wallet has no verified ${copycat.symbol} on ${net.name}, so it cannot confirm this is the real one.`}{' '}
            Anyone can create a token with any name. Only add it if you trust where the address came
            from.
          </Banner>
        )}
        {error && <Banner tone="danger">{error}</Banner>}
      </Screen>
    </form>
  );
}
