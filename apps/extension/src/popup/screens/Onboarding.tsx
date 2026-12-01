import {
  isValidMnemonic,
  MIN_PASSWORD_LENGTH,
  normalizeMnemonic,
  unknownWords,
} from '@ananth-wallet/vault/ui';
import { useMemo, useState, type FormEvent } from 'react';
import { call, type ThemePref, type WalletState } from '../../shared/messages';
import { Welcome } from './Welcome';
import {
  allCorrect,
  allFilled,
  firstEmpty,
  pickPositions,
  shuffled,
  type Picks,
} from './phrase-quiz';
import {
  Banner,
  Button,
  CheckBox,
  Field,
  PasswordInput,
  PhraseActions,
  Screen,
  TextArea,
} from '../ui';
import { useAction } from '../wallet';

type Step =
  | { name: 'welcome' }
  | { name: 'password'; mode: 'create' | 'import' }
  | { name: 'show'; password: string; mnemonic: string }
  | { name: 'confirm'; password: string; mnemonic: string }
  | { name: 'import'; password: string };

export function Onboarding({
  onDone,
  theme,
  onTheme,
}: {
  onDone: (s: WalletState) => void;
  theme: ThemePref;
  onTheme: (theme: ThemePref) => void;
}) {
  const [step, setStep] = useState<Step>({ name: 'welcome' });

  switch (step.name) {
    case 'welcome':
      return (
        <Welcome
          theme={theme}
          onTheme={onTheme}
          onCreate={() => setStep({ name: 'password', mode: 'create' })}
          onImport={() => setStep({ name: 'password', mode: 'import' })}
        />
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
  const [understood, setUnderstood] = useState(false);
  const valid = pw.length >= MIN_PASSWORD_LENGTH && pw === pw2 && understood;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) void act(() => onNext(pw));
  };

  return (
    <form className="contents" onSubmit={submit}>
      <Screen
        title="Create a password"
        subtitle="Unlocks Ananth Wallet on this device only."
        onBack={onBack}
        footer={
          <Button type="submit" className="flex-1" disabled={!valid || busy}>
            Continue
          </Button>
        }
      >
        <Field
          label="Create new password"
          hint={`Must be at least ${MIN_PASSWORD_LENGTH} characters`}
          error={tooShort ? `Must be at least ${MIN_PASSWORD_LENGTH} characters` : null}
        >
          <PasswordInput
            autoFocus
            autoComplete="new-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
        </Field>
        <Field label="Confirm password" error={mismatch ? 'Passwords do not match' : null}>
          <PasswordInput
            autoComplete="new-password"
            value={pw2}
            onChange={(e) => setPw2(e.target.value)}
          />
        </Field>
        <CheckBox checked={understood} onChange={setUnderstood}>
          If I lose this password, I will need my recovery phrase to get back into my wallet.
        </CheckBox>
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
      subtitle="The only way to restore your wallet."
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
        <>
          <ol className="grid grid-cols-3 gap-2">
            {words.map((w, i) => (
              <li
                key={i}
                className="flex gap-1.5 rounded-xl border border-border bg-bg px-2 py-1.5 font-mono text-xs"
              >
                <span className="w-4 text-right text-muted">{i + 1}</span>
                <span>{w}</span>
              </li>
            ))}
          </ol>
          <PhraseActions mnemonic={mnemonic} />
        </>
      ) : (
        <Button variant="secondary" onClick={() => setRevealed(true)}>
          Show recovery phrase
        </Button>
      )}
      <CheckBox checked={saved} onChange={setSaved} disabled={!revealed}>
        I have written down my recovery phrase.
      </CheckBox>
    </Screen>
  );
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
  // The hidden words, shuffled, as buttons to choose from.
  const [choices] = useState(() => shuffled(positions.map((p) => words[p]!)));
  const [picks, setPicks] = useState<Picks>({});
  const [selected, setSelected] = useState<number | null>(null);
  const { busy, error, act } = useAction();

  const active = selected ?? firstEmpty(positions, picks);
  const filled = allFilled(positions, picks);
  const correct = allCorrect(words, positions, picks, choices);
  const usedChoices = new Set(Object.values(picks));

  const place = (choice: number) => {
    if (active === null) return;
    setPicks({ ...picks, [active]: choice });
    setSelected(null);
  };
  const clear = (pos: number) => {
    setPicks({ ...picks, [pos]: undefined });
    setSelected(pos);
  };

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        if (correct) void act(onConfirmed);
      }}
    >
      <Screen
        title="Confirm your recovery phrase"
        subtitle="Select the missing words in the correct order."
        onBack={onBack}
        footer={
          <Button type="submit" className="flex-1" disabled={!correct || busy}>
            {busy ? 'Creating wallet…' : 'Create wallet'}
          </Button>
        }
      >
        <ol className="grid grid-cols-3 gap-2">
          {words.map((w, i) => {
            const hidden = positions.includes(i);
            const pick = picks[i];
            if (!hidden) {
              return (
                <li
                  key={i}
                  aria-label={`Word ${i + 1}, hidden`}
                  className="flex h-12 items-center gap-1.5 rounded-xl border border-border/60 bg-bg/50 px-3 text-sm text-muted/60"
                >
                  <span>{i + 1}.</span>
                  <span aria-hidden className="truncate tracking-widest">
                    {'•'.repeat(w.length)}
                  </span>
                </li>
              );
            }
            return (
              <li key={i}>
                <button
                  type="button"
                  aria-label={
                    pick === undefined ? `Word ${i + 1}, empty` : `Word ${i + 1}: ${choices[pick]}`
                  }
                  onClick={() => (pick === undefined ? setSelected(i) : clear(i))}
                  className={`flex h-12 w-full items-center gap-1.5 rounded-xl border px-3 text-sm transition-colors duration-fast ${
                    active === i ? 'border-fg bg-surface-2' : 'border-border bg-surface-2'
                  }`}
                >
                  <span className="text-muted">{i + 1}.</span>
                  {pick !== undefined && (
                    <span className="truncate font-medium text-fg">{choices[pick]}</span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>

        <div className="mt-2 grid grid-cols-3 gap-2">
          {choices.map((word, i) => (
            <Button
              key={i}
              variant="secondary"
              className="h-14"
              disabled={usedChoices.has(i) || active === null}
              onClick={() => place(i)}
            >
              {word}
            </Button>
          ))}
        </div>

        {filled && !correct && (
          <Banner tone="warning">
            These are not in the right order. Tap a word in the grid to take it out, then try again.
          </Banner>
        )}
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
        subtitle="Use the recovery phrase of an existing wallet."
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
