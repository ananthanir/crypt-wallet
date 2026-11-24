import {
  isValidMnemonic,
  MIN_PASSWORD_LENGTH,
  normalizeMnemonic,
  unknownWords,
} from '@ananth-wallet/vault';
import { useState } from 'react';
import { Banner, Button, Field, Input, Screen, TextArea } from '../ui';
import { useAction } from '../wallet';
import { call, type WalletState } from '../../shared/messages';

export function Unlock({
  onUnlocked,
  allowReset = true,
}: {
  onUnlocked: (s: WalletState) => void;
  /** Hidden in the approval window: resetting mid-request would be confusing. */
  allowReset?: boolean;
}) {
  const [pw, setPw] = useState('');
  const [resetting, setResetting] = useState(false);
  const { busy, error, act } = useAction();

  if (resetting) return <ResetWallet onBack={() => setResetting(false)} onDone={onUnlocked} />;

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
          {allowReset && (
            <Button
              variant="ghost"
              className="self-center text-xs"
              onClick={() => setResetting(true)}
            >
              Forgot password?
            </Button>
          )}
        </div>
      </Screen>
    </form>
  );
}

/**
 * The password only unlocks this browser's copy; the recovery phrase is the real key. Reset
 * replaces the stored wallet with one imported from the phrase and a new password.
 */
function ResetWallet({ onBack, onDone }: { onBack: () => void; onDone: (s: WalletState) => void }) {
  const [phrase, setPhrase] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [understood, setUnderstood] = useState(false);
  const { busy, error, act } = useAction();

  const unknown = unknownWords(phrase);
  const phraseOk = isValidMnemonic(phrase);
  const pwOk = pw.length >= MIN_PASSWORD_LENGTH && pw === pw2;
  const phraseProblem =
    unknown.length > 0
      ? `Not in the word list: ${unknown.slice(0, 3).join(', ')}`
      : phrase.trim() && !phraseOk
        ? 'This is not a valid 12 or 24 word recovery phrase'
        : null;

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        if (phraseOk && pwOk && understood) {
          void act(async () =>
            onDone(
              await call('wallet:resetWithPhrase', {
                mnemonic: normalizeMnemonic(phrase),
                password: pw,
              }),
            ),
          );
        }
      }}
    >
      <Screen
        title="Reset with recovery phrase"
        onBack={onBack}
        footer={
          <Button
            type="submit"
            variant="danger"
            className="flex-1"
            disabled={!phraseOk || !pwOk || !understood || busy}
          >
            {busy ? 'Restoring…' : 'Reset and restore'}
          </Button>
        }
      >
        <Banner tone="warning">
          This removes the wallet stored in this browser and restores it from your recovery phrase
          with a new password. Connected sites and activity history are cleared. If you enter a
          different phrase, you will lose access to the current wallet unless you have its phrase.
        </Banner>
        <Field label="Recovery phrase" error={phraseProblem}>
          <TextArea
            rows={3}
            autoComplete="off"
            spellCheck={false}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
          />
        </Field>
        <Field label="New password" hint={`At least ${MIN_PASSWORD_LENGTH} characters`}>
          <Input
            type="password"
            autoComplete="new-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
        </Field>
        <Field
          label="Confirm new password"
          error={pw2 && pw !== pw2 ? 'Passwords do not match' : null}
        >
          <Input
            type="password"
            autoComplete="new-password"
            value={pw2}
            onChange={(e) => setPw2(e.target.value)}
          />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={understood}
            onChange={(e) => setUnderstood(e.target.checked)}
          />
          I understand this replaces the wallet in this browser.
        </label>
        {error && <Banner tone="danger">{error}</Banner>}
      </Screen>
    </form>
  );
}
