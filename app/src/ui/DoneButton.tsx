import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

const DONE_MS = 1800;

/**
 * A button's "done" moment: `flash('Copied')` turns it green with a tick and that word for a
 * moment (index.css's `.done-button`), so a tap that worked says so where the finger is.
 */
export function useDoneFlash(): { done: string | null; flash: (label: string) => void } {
  const [done, setDone] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const flash = useCallback((label: string) => {
    if (timer.current !== null) clearTimeout(timer.current);
    setDone(label);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setDone(null);
    }, DONE_MS);
  }, []);
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);
  return { done, flash };
}

/** The button's content: its own label, or the tick and the done word. Give the button `done-button` and `data-done`. */
export function DoneLabel({ done, children }: { done: string | null; children: ReactNode }) {
  if (!done) return <>{children}</>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path pathLength={1} d="M5 12l5 5 9-10" />
      </svg>
      {done}
    </span>
  );
}
