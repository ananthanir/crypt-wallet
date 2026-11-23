import {
  isValidMnemonic,
  MIN_PASSWORD_LENGTH,
  normalizeMnemonic,
  unknownWords,
} from '@ananth-wallet/vault';
import { useMemo, useState, type FormEvent } from 'react';
import { call, type WalletState } from '../../shared/messages';
import { Banner, Button, Field, Input, Screen, TextArea } from '../ui';
import { useAction } from '../wallet';

type Step =
  | { name: 'welcome' }
  | { name: 'password'; mode: 'create' | 'import' }
  | { name: 'show'; password: string; mnemonic: string }
  | { name: 'confirm'; password: string; mnemonic: string }
  | { name: 'import'; password: string };

export function Onboarding({ onDone }: { onDone: (s: WalletState) => void }) {
  const [step, setStep] = useState<Step>({ name: 'welcome' });

  switch (step.name) {
    case 'welcome':
      return (
        <Screen title="ananth-wallet">
          <div className="flex flex-1 flex-col justify-center gap-3">
            <p className="text-sm text-muted">
              A wallet for Ethereum and EVM networks that shows transactions in plain language.
            </p>
            <Button onClick={() => setStep({ name: 'password', mode: 'create' })}>
              Create a new wallet
            </Button>
            <Button
              variant="secondary"
              onClick={() => setStep({ name: 'password', mode: 'import' })}
            >
              Import with recovery phrase
            </Button>
          </div>
        </Screen>
      );

    case 'password':
      return (
        <PasswordStep
          onBack={() => setStep({ name: 'welcome' })}
          onNext={async (password) => {
            if (step.mode === 'import') return setStep({ name: 'import', password });
            const { mnemonic } = await call('onboarding:generate', { words: 12 });
            setStep({ name: 'show', password, mnemonic });
          }}
        />
      );

    case 'show':
      return (
        <ShowPhrase
          mnemonic={step.mnemonic}
          onBack={() => setStep({ name: 'welcome' })}
          onNext={() => setStep({ ...step, name: 'confirm' })}
        />
      );

    case 'confirm':
      return (
        <ConfirmPhrase
          mnemonic={step.mnemonic}
          onBack={() => setStep({ ...step, name: 'show' })}
          onConfirmed={() =>
            call('onboarding:create', { mnemonic: step.mnemonic, password: step.password }).then(
              onDone,
            )
          }
        />
      );

    case 'import':
      return (
        <ImportPhrase
          onBack={() => setStep({ name: 'welcome' })}
          onImport={(mnemonic) =>
            call('onboarding:create', { mnemonic, password: step.password }).then(onDone)
          }
        />
      );
  }
}

function PasswordStep({
  onBack,
  onNext,
}: {
  onBack: () => void;
  onNext: (password: string) => Promise<void>;
}) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const { busy, error, act } = useAction();
  const tooShort = pw.length > 0 && pw.length < MIN_PASSWORD_LENGTH;
  const mismatch = pw2.length > 0 && pw !== pw2;
  const valid = pw.length >= MIN_PASSWORD_LENGTH && pw === pw2;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) void act(() => onNext(pw));
  };

  return (
    <form className="contents" onSubmit={submit}>
      <Screen
        title="Set a password"
        onBack={onBack}
        footer={
          <Button type="submit" className="flex-1" disabled={!valid || busy}>
            Continue
          </Button>
        }
      >
        <p className="text-sm text-muted">
          This password unlocks the wallet on this computer only. It cannot recover your wallet; the
          recovery phrase does that.
        </p>
        <Field
          label="Password"
          hint={`At least ${MIN_PASSWORD_LENGTH} characters`}
          error={tooShort ? `At least ${MIN_PASSWORD_LENGTH} characters` : null}
        >
          <Input
            type="password"
            autoFocus
            autoComplete="new-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
        </Field>
        <Field label="Confirm password" error={mismatch ? 'Passwords do not match' : null}>
          <Input
            type="password"
            autoComplete="new-password"
            value={pw2}
            onChange={(e) => setPw2(e.target.value)}
          />
        </Field>
        {error && <Banner tone="danger">{error}</Banner>}
      </Screen>
    </form>
  );
}

function ShowPhrase({
  mnemonic,
  onBack,
  onNext,
}: {
  mnemonic: string;
  onBack: () => void;
  onNext: () => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const [saved, setSaved] = useState(false);
  const words = mnemonic.split(' ');

  return (
    <Screen
      title="Your recovery phrase"
      onBack={onBack}
      footer={
        <Button className="flex-1" disabled={!revealed || !saved} onClick={onNext}>
          Continue
        </Button>
      }
    >
      <Banner tone="warning">
        Write these 12 words down on paper, in order, and keep them offline. Anyone with them can
        take your funds. ananth-wallet will never ask for them.
      </Banner>
      {revealed ? (
        <ol className="grid grid-cols-3 gap-2">
          {words.map((w, i) => (
            <li
              key={i}
              className="flex gap-1.5 rounded-md border border-border bg-surface px-2 py-1.5 font-mono text-xs"
            >
              <span className="w-4 text-right text-muted">{i + 1}</span>
              <span>{w}</span>
            </li>
          ))}
        </ol>
      ) : (
        <Button variant="secondary" onClick={() => setRevealed(true)}>
          Show recovery phrase
        </Button>
      )}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
          disabled={!revealed}
        />
        I have written down my recovery phrase.
      </label>
    </Screen>
  );
}

function pickPositions(count: number, total: number): number[] {
  const picked = new Set<number>();
  const rand = new Uint32Array(1);
  while (picked.size < count) {
    crypto.getRandomValues(rand);
    picked.add(rand[0]! % total);
  }
  return [...picked].sort((a, b) => a - b);
}

function ConfirmPhrase({
  mnemonic,
  onBack,
  onConfirmed,
}: {
  mnemonic: string;
  onBack: () => void;
  onConfirmed: () => Promise<unknown>;
}) {
  const words = mnemonic.split(' ');
  const [positions] = useState(() => pickPositions(3, words.length));
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const { busy, error, act } = useAction();
  const allCorrect = positions.every((p) => (answers[p] ?? '').trim().toLowerCase() === words[p]);

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        if (allCorrect) void act(onConfirmed);
      }}
    >
      <Screen
        title="Confirm your phrase"
        onBack={onBack}
        footer={
          <Button type="submit" className="flex-1" disabled={!allCorrect || busy}>
            {busy ? 'Creating wallet…' : 'Create wallet'}
          </Button>
        }
      >
        <p className="text-sm text-muted">Enter these words from your recovery phrase.</p>
        {positions.map((p, i) => (
          <Field key={p} label={`Word #${p + 1}`}>
            <Input
              autoFocus={i === 0}
              autoComplete="off"
              spellCheck={false}
              value={answers[p] ?? ''}
              onChange={(e) => setAnswers({ ...answers, [p]: e.target.value })}
            />
          </Field>
        ))}
        {error && <Banner tone="danger">{error}</Banner>}
      </Screen>
    </form>
  );
}

function ImportPhrase({
  onBack,
  onImport,
}: {
  onBack: () => void;
  onImport: (mnemonic: string) => Promise<unknown>;
}) {
  const [input, setInput] = useState('');
  const { busy, error, act } = useAction();
  const normalized = normalizeMnemonic(input);
  const count = normalized ? normalized.split(' ').length : 0;
  const unknown = useMemo(() => unknownWords(input), [input]);
  const valid = isValidMnemonic(input);

  let problem: string | null = null;
  if (unknown.length > 0) problem = `Not in the word list: ${unknown.slice(0, 3).join(', ')}`;
  else if (count > 0 && ![12, 15, 18, 21, 24].includes(count))
    problem = `${count} words. Expected 12 or 24.`;
  else if ([12, 15, 18, 21, 24].includes(count) && !valid)
    problem = 'Words are valid but the phrase checksum is not. Check the order.';

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void act(() => onImport(normalized));
      }}
    >
      <Screen
        title="Import wallet"
        onBack={onBack}
        footer={
          <Button type="submit" className="flex-1" disabled={!valid || busy}>
            {busy ? 'Importing…' : 'Import'}
          </Button>
        }
      >
        <Field label="Recovery phrase" hint="12 or 24 words separated by spaces" error={problem}>
          <TextArea
            rows={4}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </Field>
        {error && <Banner tone="danger">{error}</Banner>}
      </Screen>
    </form>
  );
}
