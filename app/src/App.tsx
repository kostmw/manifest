import { useState } from 'react';
import { Scanner } from './capture/Scanner';
import { ReviewQueue } from './review/ReviewQueue';
import { AddCards } from './search/AddCards';
import { BatchView } from './session/BatchView';
import { useBatches } from './session/useBatches';
import { TabIcon, type TabIconName } from './ui/icons';
import { TabBadge } from './ui/TabBadge';
import { LegalFooter } from './ui/LegalFooter';
import { OfflineNotice } from './ui/OfflineStatus';
import { UpdateBanner } from './ui/UpdateBanner';

type Tab = 'add' | 'batch' | 'review' | 'scan';

const TAB_KEY = 'manifest.tab';
/** The tab the app opens on: the last one used, else Scan (mass scanning is the main use). */
function initialTab(): Tab {
  try {
    const saved = localStorage.getItem(TAB_KEY);
    if (saved === 'add' || saved === 'batch' || saved === 'review' || saved === 'scan') return saved;
  } catch {
    // Storage blocked: open on Scan.
  }
  return 'scan';
}

export function App() {
  const [tab, setTabState] = useState<Tab>(initialTab);
  const setTab = (next: Tab) => {
    setTabState(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Not remembered; harmless.
    }
  };
  /** The scanned card to show first when the review queue opens from the scanner. */
  const [reviewStart, setReviewStart] = useState<string | null>(null);
  /** How many times each tab was tapped, so its icon plays again on every tap (never on load). */
  const [taps, setTaps] = useState<Record<Tab, number>>({ add: 0, batch: 0, review: 0, scan: 0 });
  const batches = useBatches();
  const total = batches.items.reduce((sum, item) => sum + item.qty, 0);

  // Short labels, the counts in a badge that is never cut off (a long label hid them: "Review (…").
  const tabs: { id: Tab; label: string; icon: TabIconName; count: number }[] = [
    { id: 'scan', label: 'Scan', icon: 'scan', count: 0 },
    { id: 'review', label: 'Review', icon: 'review', count: batches.reviewCount },
    { id: 'batch', label: 'Batch', icon: 'batch', count: total },
    { id: 'add', label: 'Search', icon: 'search', count: 0 },
  ];

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col pt-[env(safe-area-inset-top)] pb-[var(--nav)]">
      <header className="flex items-baseline gap-3 px-4 pt-3">
        <h1 className="font-display text-xl font-bold tracking-tight text-accent">Manifest</h1>
      </header>
      {/* At the bottom, within reach of a thumb. */}
      <nav
        aria-label="Sections"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-800 bg-[#16161b]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <div className="mx-auto grid h-[4.25rem] max-w-3xl grid-cols-4">
          {tabs.map(({ id, label, icon, count }) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? 'page' : undefined}
              aria-label={count > 0 ? `${label}, ${count}` : label}
              onClick={() => {
                setReviewStart(null);
                setTab(id);
                setTaps((current) => ({ ...current, [id]: current[id] + 1 }));
              }}
              className={`flex min-w-0 flex-col-reverse items-center justify-center gap-1 text-xs transition-colors ${
                tab === id ? 'font-semibold text-accent' : 'font-medium text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {/* The label comes first in the page so the visible words read as the name does ("Batch, 3"); shown under the icon. */}
              <span className="truncate">{label}</span>{' '}
              <span className="relative">
                <TabIcon name={icon} strokeWidth={tab === id ? 2.2 : 1.9} play={taps[id]} />
                <TabBadge count={count} tone={id === 'review' ? 'review' : 'plain'} scope={batches.active?.id ?? null} counted={batches.counted} />
              </span>
            </button>
          ))}
        </div>
      </nav>
      <main className="flex flex-1 flex-col gap-4 px-4 py-3">
        <UpdateBanner />
        <OfflineNotice />
        {batches.storageFailed && (
          <p role="alert" className="rounded-xl bg-amber-950 p-3 text-sm leading-relaxed text-amber-200">
            Your browser is blocking on-device storage, so Manifest can't save cards. Private windows can cause this.
            Try a normal window.
          </p>
        )}
        {/* These two stay mounted so that switching tabs keeps a search in progress. */}
        <div hidden={tab !== 'add'}>
          <AddCards batch={batches.active} />
        </div>
        <div hidden={tab !== 'batch'}>
          <BatchView state={batches} onAddCards={() => setTab('add')} />
        </div>
        {/* Mounted only while visible, so that its single-key shortcuts can't fire from another tab. */}
        {tab === 'review' && batches.active && <ReviewQueue batch={batches.active} startAt={reviewStart} onScan={() => setTab('scan')} />}
        {/* The scanner is mounted only while visible, so that leaving this tab turns the camera off. */}
        {tab === 'scan' && (
          <Scanner
            batch={batches.active}
            cardCount={total}
            reviewCount={batches.reviewCount}
            onOpenReview={(reviewId) => {
              setReviewStart(reviewId ?? null);
              setTab('review');
            }}
          />
        )}
      </main>
      <LegalFooter />
    </div>
  );
}
