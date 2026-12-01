/**
 * Sites that may see accounts in this wallet: which accounts each one sees, a way to change
 * that, and Disconnect. Opened from the globe button in Home's header and from Settings.
 */
import { useState } from 'react';
import type { Address } from 'viem';
import { shortAddress } from '../../shared/format';
import type { SitePermission } from '../../shared/messages';
import { Banner, Button, Screen } from '../ui';
import { useAction, useLoader, useWallet } from '../wallet';

/** A simple globe, used for the header button and as each site's placeholder icon. */
export function GlobeIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5S9.7 5.9 12 3.5Z" />
    </svg>
  );
}

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function since(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function ConnectedSites({ onBack }: { onBack: () => void }) {
  const { run } = useWallet();
  const sites = useLoader(() => run('sites:list', null), 'sites');
  const [editing, setEditing] = useState<string | null>(null);
  const list = sites.data;

  return (
    <Screen
      compact
      title="Connected sites"
      subtitle="Sites that can see accounts in this wallet"
      onBack={onBack}
    >
      {sites.error && (
        <Banner compact tone="danger">
          {sites.error}
        </Banner>
      )}
      {list?.length === 0 && (
        <div className="flex shrink-0 flex-col items-center gap-2 rounded-xl bg-bg px-4 py-6 text-center">
          <span className="text-muted">
            <GlobeIcon size={28} />
          </span>
          <p className="text-sm font-medium">No sites connected</p>
          <p className="text-xs text-muted">
            When you connect to a site, it appears here and you can choose which accounts it sees.
          </p>
        </div>
      )}
      {list?.map((site) => (
        <SiteCard
          key={site.origin}
          site={site}
          editing={editing === site.origin}
          onEdit={() => setEditing(site.origin)}
          onDone={() => {
            setEditing(null);
            void sites.reload();
          }}
        />
      ))}
      {list && list.length > 0 && (
        <p className="shrink-0 text-xs text-muted">
          A site sees only the accounts you allow, and only while the wallet is unlocked.
        </p>
      )}
    </Screen>
  );
}

function SiteCard({
  site,
  editing,
  onEdit,
  onDone,
}: {
  site: SitePermission;
  editing: boolean;
  onEdit: () => void;
  onDone: () => void;
}) {
  const { state, run } = useWallet();
  const { busy, error, act } = useAction();
  const url = new URL(site.origin);
  const insecure = url.protocol !== 'https:' && url.hostname !== 'localhost';
  const nameOf = (a: Address) =>
    state.accounts.find((x) => sameAddress(x.address, a))?.name ?? shortAddress(a);
  const [picked, setPicked] = useState<Address[]>(site.accounts);
  const toggle = (a: Address) =>
    setPicked((p) =>
      p.some((x) => sameAddress(x, a)) ? p.filter((x) => !sameAddress(x, a)) : [...p, a],
    );

  const disconnect = () =>
    void act(async () => {
      await run('sites:revoke', { origin: site.origin });
      onDone();
    });

  return (
    <article className="shrink-0 rounded-xl bg-bg px-3 py-2.5">
      <header className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
          <GlobeIcon size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={site.origin}>
            {url.host}
          </p>
          <p className="text-[11px] leading-4 text-muted">
            {insecure && <span className="text-warning">Not secure (http) · </span>}
            Connected {since(site.connectedAt)}
          </p>
        </div>
        {!editing && (
          <Button
            variant="secondary"
            className="h-7 shrink-0 rounded-lg px-2.5 text-xs"
            onClick={onEdit}
            aria-label={`Edit accounts for ${url.host}`}
          >
            Edit
          </Button>
        )}
      </header>

      {editing ? (
        <div className="mt-2 flex flex-col gap-1.5">
          <p className="text-xs text-muted">Accounts this site can see</p>
          <ul className="flex flex-col gap-1">
            {state.accounts.map((a) => {
              const on = picked.some((x) => sameAddress(x, a.address));
              return (
                <li key={a.address}>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-surface px-2.5 py-1.5 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-[var(--color-fg)]"
                      checked={on}
                      onChange={() => toggle(a.address)}
                    />
                    <span className="min-w-0 flex-1 truncate">{a.name}</span>
                    <span className="font-mono text-[11px] text-muted">
                      {shortAddress(a.address)}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {picked.length === 0 && (
            <p className="text-xs text-warning">Choose at least one account, or disconnect.</p>
          )}
          <div className="mt-1 flex gap-2">
            <Button
              variant="secondary"
              className="h-8 flex-1 rounded-lg text-xs"
              disabled={busy}
              onClick={() => {
                setPicked(site.accounts);
                onDone();
              }}
            >
              Cancel
            </Button>
            <Button
              className="h-8 flex-1 rounded-lg text-xs"
              disabled={busy || picked.length === 0}
              onClick={() =>
                void act(async () => {
                  await run('sites:setAccounts', { origin: site.origin, accounts: picked });
                  onDone();
                })
              }
            >
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
          <Button
            variant="ghost"
            className="h-8 rounded-lg text-xs text-danger hover:text-danger"
            disabled={busy}
            onClick={disconnect}
          >
            Disconnect {url.host}
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-1">
          {site.accounts.map((a) => (
            <span
              key={a}
              title={a}
              className="rounded-lg bg-surface px-2 py-0.5 text-[11px] text-fg"
            >
              {nameOf(a)}
            </span>
          ))}
        </div>
      )}
      {error && (
        <div className="mt-2">
          <Banner compact tone="danger">
            {error}
          </Banner>
        </div>
      )}
    </article>
  );
}
