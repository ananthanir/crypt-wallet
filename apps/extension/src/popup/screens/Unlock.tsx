import { useState } from 'react';
import { Banner, Button, Field, Input, Screen } from '../ui';
import { useAction } from '../wallet';
import { call, type WalletState } from '../../shared/messages';

export function Unlock({ onUnlocked }: { onUnlocked: (s: WalletState) => void }) {
  const [pw, setPw] = useState('');
  const { busy, error, act } = useAction();

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        void act(async () => onUnlocked(await call('wallet:unlock', { password: pw })));
      }}
    >
      <Screen
        title="ananth-wallet"
        footer={
          <Button type="submit" className="flex-1" disabled={!pw || busy}>
            {busy ? 'Unlocking…' : 'Unlock'}
          </Button>
        }
      >
        <div className="flex flex-1 flex-col justify-center gap-3">
          <Field label="Password">
            <Input
              type="password"
              autoFocus
              autoComplete="current-password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
            />
          </Field>
          {error && <Banner tone="danger">{error}</Banner>}
        </div>
      </Screen>
    </form>
  );
}
