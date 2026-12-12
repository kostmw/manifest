import { useEffect, useRef, useState } from 'react';

/** A rise this size or smaller is a card being added and gets a "+N"; a larger one (a merge, a restore) only bounces. */
const SMALL_RISE = 9;

/**
 * A tab's count. It bounces when the count goes up (a card added, a card sent to review), with a
 * small "+1" floating off it, so a scan is noticed from any tab. Never on load, on a switch of
 * batch, or when the count goes down.
 */
export function TabBadge({
  count,
  tone,
  scope,
  counted,
}: {
  count: number;
  tone: 'plain' | 'review';
  /** The batch counted: a change of batch is not a rise. */
  scope: string | null;
  /** False while the counts are still loading. */
  counted: boolean;
}) {
  const last = useRef<{ scope: string | null; count: number } | null>(null);
  const [bump, setBump] = useState<{ n: number; rise: number }>({ n: 0, rise: 0 });

  useEffect(() => {
    if (!counted) return;
    const before = last.current;
    last.current = { scope, count };
    if (!before || before.scope !== scope || count <= before.count) return;
    const rise = count - before.count;
    setBump((current) => ({ n: current.n + 1, rise: rise <= SMALL_RISE ? rise : 0 }));
  }, [count, scope, counted]);

  if (count <= 0) return null;
  return (
    <>
      {/* The tab's own label carries the count ("Batch, 3"), so the number is for the eye only. */}
      <span
        key={bump.n}
        aria-hidden="true"
        className={`absolute -top-1.5 left-4 min-w-[1.15rem] rounded-full px-1.5 text-center text-[11px] leading-[1.15rem] font-bold tabular-nums ${
          tone === 'review' ? 'bg-amber-400 text-zinc-950' : 'bg-zinc-600 text-zinc-50'
        } ${bump.n > 0 ? 'badge-bump' : ''}`}
      >
        {count > 999 ? '999+' : count}
      </span>
      {bump.n > 0 && bump.rise > 0 && (
        <span
          key={`rise-${bump.n}`}
          aria-hidden="true"
          className={`badge-rise pointer-events-none absolute -top-2 left-7 font-display text-xs font-bold ${tone === 'review' ? 'text-amber-300' : 'text-emerald-300'}`}
        >
          +{bump.rise}
        </span>
      )}
    </>
  );
}
