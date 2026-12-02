import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A panel that slides up from the bottom (a modal `<dialog>`): settings, export
 * and other things that needn't take room on the screen behind it. Its content
 * stays mounted while closed, so switches keep their state.
 */
/** Matches the sheet-down animation in index.css. */
const SHEET_CLOSE_MS = 200;

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const closing = useRef<number | null>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (closing.current !== null) {
      clearTimeout(closing.current);
      closing.current = null;
      delete dialog.dataset.closing;
    }
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) {
      // Slides away first (index.css), then closes; at once for Reduce Motion.
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        dialog.close();
        return;
      }
      dialog.dataset.closing = '';
      closing.current = window.setTimeout(() => {
        closing.current = null;
        delete dialog.dataset.closing;
        dialog.close();
      }, SHEET_CLOSE_MS);
    }
  }, [open]);
  useEffect(() => () => {
    if (closing.current !== null) clearTimeout(closing.current);
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="sheet"
      onClose={onClose}
      // Escape: close the same way as the Close button, so the sheet slides away.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A tap on the dimmed backdrop (the dialog itself, outside its content) closes it.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet-body flex flex-col gap-4 px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
        <span aria-hidden="true" className="mx-auto h-1.5 w-10 rounded-full bg-zinc-700" />
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex size-11 flex-none items-center justify-center rounded-full bg-zinc-800 text-zinc-100 hover:bg-zinc-700"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
