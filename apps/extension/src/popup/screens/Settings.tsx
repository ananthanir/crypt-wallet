import { useState } from 'react';
import { Banner, Button, Field, Input, Screen } from '../ui';
import { useAction, useLoader, useWallet } from '../wallet';
import { ManageNetworks } from './ManageNetworks';

export function Settings({ onBack }: { onBack: () => void }) {
  const { state, run } = useWallet();
  const { prefs } = state;
  const { error, act } = useAction();
  const [view, setView] = useState<'main' | 'networks'>('main');

  if (view === 'networks') return <ManageNetworks onBack={() => setView('main')} />;

  return (
    <Screen
      title="Settings"
      onBack={onBack}
      footer={
        <Button
          variant="secondary"
          className="flex-1"
          onClick={() => void act(() => run('wallet:lock', null))}
        >
          Lock wallet
        </Button>
      }
    >
      {error && <Banner tone="danger">{error}</Banner>}

      <Field
        label="Animations"
        hint="Off removes all transitions. Your system's reduce-motion setting is always respected."
      >
        <select
          className="h-9 rounded-md border border-border bg-bg px-2 text-sm"
          value={prefs.motion}
          onChange={(e) =>
            void act(() => run('prefs:update', { motion: e.target.value as 'minimal' | 'off' }))
          }
        >
          <option value="minimal">Minimal</option>
          <option value="off">Off</option>
        </select>
      </Field>

      <Field label="Auto-lock after inactivity">
        <select
          className="h-9 rounded-md border border-border bg-bg px-2 text-sm"
          value={prefs.autoLockMinutes}
          onChange={(e) =>
            void act(() => run('prefs:update', { autoLockMinutes: Number(e.target.value) }))
          }
        >
          {[1, 5, 15, 30, 60, 240].map((m) => (
            <option key={m} value={m}>
              {m < 60 ? `${m} minute${m > 1 ? 's' : ''}` : `${m / 60} hour${m > 60 ? 's' : ''}`}
            </option>
          ))}
        </select>
      </Field>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={prefs.showTestnets}
          onChange={(e) => void act(() => run('prefs:update', { showTestnets: e.target.checked }))}
        />
        Show test networks
      </label>

      <Button variant="secondary" className="self-start" onClick={() => setView('networks')}>
        Networks and RPCs…
      </Button>

      <Decoding />

      <ConnectedSites />

      <RevealPhrase />
    </Screen>
  );
}

function Decoding() {
  const { state, run } = useWallet();
  const status = useLoader(() => run('decoder:status', null), 'decoder');
  const { error, act } = useAction();
  const s = status.data;
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-sm font-medium">Transaction decoding</h2>
      <p className="text-xs text-muted">
        {!s
          ? 'Checking…'
          : s.source === 'database'
            ? `Offline database: ${s.selectors.toLocaleString('en-US')} known functions${s.generatedAt ? `, built ${s.generatedAt.slice(0, 10)}` : ''}.`
            : `Offline database not installed: using ${s.selectors} built-in functions. Run "pnpm data:selectors" and rebuild.`}
      </p>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={state.prefs.onlineLookup}
          onChange={(e) => void act(() => run('prefs:update', { onlineLookup: e.target.checked }))}
        />
        <span>
          Look up unknown functions online
          <span className="block text-xs text-muted">
            Only when the offline database has no match. Sends the 4-byte function ID (not your
            address or the transaction) to Sourcify.
          </span>
        </span>
      </label>
      {error && <Banner tone="danger">{error}</Banner>}
    </section>
  );
}

function ConnectedSites() {
  const { run } = useWallet();
  const sites = useLoader(() => run('sites:list', null), 'sites');
  const { error, act } = useAction();
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-sm font-medium">Connected sites</h2>
      {sites.data?.length === 0 && <p className="text-xs text-muted">No sites connected.</p>}
      <ul className="flex flex-col">
        {sites.data?.map((s) => (
          <li
            key={s.origin}
            className="flex items-center gap-2 border-b border-border py-1.5 text-sm last:border-0"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">{new URL(s.origin).host}</span>
              <span className="text-xs text-muted">
                {s.accounts.length} account{s.accounts.length === 1 ? '' : 's'}
              </span>
            </span>
            <Button
              variant="secondary"
              className="h-7 text-xs"
              onClick={() =>
                void act(async () => {
                  await run('sites:revoke', { origin: s.origin });
                  await sites.reload();
                })
              }
            >
              Disconnect
            </Button>
          </li>
        ))}
      </ul>
      {(error ?? sites.error) && <Banner tone="danger">{error ?? sites.error}</Banner>}
    </section>
  );
}

function RevealPhrase() {
  const { run } = useWallet();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [mnemonic, setMnemonic] = useState<string | null>(null);
  const { busy, error, act } = useAction();

  if (!open) {
    return (
      <Button variant="ghost" className="self-start" onClick={() => setOpen(true)}>
        Reveal recovery phrase…
      </Button>
    );
  }
  if (mnemonic) {
    return (
      <div className="flex flex-col gap-2">
        <Banner tone="warning">Never share this. Anyone with it can take your funds.</Banner>
        <ol className="grid grid-cols-3 gap-1.5">
          {mnemonic.split(' ').map((w, i) => (
            <li
              key={i}
              className="flex gap-1.5 rounded border border-border bg-surface px-2 py-1 font-mono text-xs"
            >
              <span className="w-4 text-right text-muted">{i + 1}</span>
              {w}
            </li>
          ))}
        </ol>
        <Button
          variant="secondary"
          onClick={() => {
            setMnemonic(null);
            setOpen(false);
            setPw('');
          }}
        >
          Hide
        </Button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void act(async () =>
          setMnemonic((await run('wallet:revealMnemonic', { password: pw })).mnemonic),
        );
      }}
    >
      <Field label="Enter your password to reveal">
        <Input
          type="password"
          autoFocus
          autoComplete="current-password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
        />
      </Field>
      {error && <Banner tone="danger">{error}</Banner>}
      <div className="flex gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            setOpen(false);
            setPw('');
          }}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={!pw || busy}>
          Reveal
        </Button>
      </div>
    </form>
  );
}
