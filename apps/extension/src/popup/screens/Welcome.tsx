import { useMemo } from 'react';
import type { ThemePref } from '../../shared/messages';
import { ThemeSelect } from '../ThemeSelect';
import { INFINITY_VIEWBOX, infinityFacets } from './infinity';

/**
 * The first screen: the wordmark, two big pill buttons, a theme picker in the top-right
 * corner, and a low-poly infinity sign at the bottom. It covers the whole page.
 */
export function Welcome({
  theme,
  onTheme,
  onCreate,
  onImport,
}: {
  theme: ThemePref;
  onTheme: (theme: ThemePref) => void;
  onCreate: () => void;
  onImport: () => void;
}) {
  return (
    <div className="fixed inset-0 z-10 flex flex-col items-center overflow-hidden bg-canvas">
      <div className="flex w-full justify-end p-5">
        <ThemeSelect value={theme} onChange={onTheme} />
      </div>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-start gap-12 pt-[9vh]">
        <h1 className="text-center text-6xl font-black leading-[0.92] tracking-tight text-brand">
          Anfinia
          <br />
          Wallet
        </h1>
        <div className="flex w-72 max-w-[80vw] flex-col gap-3">
          <button
            type="button"
            onClick={onCreate}
            className="h-14 rounded-xl bg-fg text-base font-medium text-bg transition-opacity duration-fast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Create a new wallet
          </button>
          <button
            type="button"
            onClick={onImport}
            className="h-14 rounded-xl border border-border bg-bg text-base font-medium text-fg transition-opacity duration-fast hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            I have an existing wallet
          </button>
        </div>
      </main>

      <InfinitySign className="mb-[6vh] h-[16vh] max-h-56 w-auto shrink-0" />
    </div>
  );
}

/**
 * A low-poly infinity sign: flat triangles shaded between the theme's accent (lit) and a deep shadow colour, with
 * thin canvas-coloured seams so the facets show. Decorative.
 */
function InfinitySign({ className }: { className?: string }) {
  const facets = useMemo(() => infinityFacets(), []);
  return (
    <svg
      viewBox={`0 0 ${INFINITY_VIEWBOX.width} ${INFINITY_VIEWBOX.height}`}
      className={className}
      aria-hidden
    >
      {facets.map((f, i) => (
        <polygon
          key={i}
          points={f.points}
          style={{
            fill: `color-mix(in srgb, var(--color-accent) ${Math.round(f.light * 100)}%, var(--color-facet-shadow))`,
            stroke: 'var(--color-canvas)',
            strokeWidth: 0.8,
            strokeLinejoin: 'round',
          }}
        />
      ))}
    </svg>
  );
}
