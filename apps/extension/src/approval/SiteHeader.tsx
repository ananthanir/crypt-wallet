import { Banner } from '../popup/ui';

/** Show exactly which site is asking. Punycode is shown as-is so look-alike domains stand out. */
export function SiteHeader({ origin, compact = false }: { origin: string; compact?: boolean }) {
  const url = new URL(origin);
  const insecure = url.protocol !== 'https:' && url.hostname !== 'localhost';
  const idn = url.hostname.split('.').some((label) => label.startsWith('xn--'));
  return (
    <div className="flex flex-col gap-2">
      {compact ? (
        <p className="text-xs text-muted">
          Requested by <span className="break-all font-semibold text-fg">{url.host}</span>
        </p>
      ) : (
        <div className="rounded-md border border-border bg-surface p-3 text-center">
          <p className="break-all text-base font-semibold">{url.host}</p>
          <p className="break-all text-xs text-muted">{origin}</p>
        </div>
      )}
      {insecure && (
        <Banner tone="warning">This site does not use a secure (https) connection.</Banner>
      )}
      {idn && (
        <Banner tone="warning">
          This address uses international characters (xn--). Check it is not a look-alike of a site
          you know.
        </Banner>
      )}
    </div>
  );
}
