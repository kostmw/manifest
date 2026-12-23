import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { DEFAULT_GAME } from '../games/registry';
import type { FrameOutcome, ScanResult } from '../recognize/recognize.worker';
import { useRecognizer } from '../recognize/useRecognizer';
import { printingCode } from '../review/explain';
import { ReviewCard } from '../review/ReviewCard';
import { intake, UNREADABLE_BELOW } from '../session/intake';
import { getReview, discardReview } from '../session/reviews';
import { logEvent, logFlashlight, logGone, logQuiet, testLogEnabled, type TestLogLive, type TestLogSettings } from '../session/testLog';
import { logOutcome, recordRead } from '../session/testLogRecord';
import type { Batch, ReviewItem } from '../session/types';
import { cameraResolution, debugEnabled, formatTimings, setCameraResolution, setDebugEnabled } from '../ui/debug';
import {
  canVibrate,
  cue,
  dismissSoundTip,
  setSoundMode,
  silentSwitchMatters,
  soundMode,
  soundTipDismissed,
  unlockAudio,
  type SoundMode,
} from '../ui/feedback';
import { Icon } from '../ui/icons';
import { Sheet } from '../ui/Sheet';
import { Switch } from '../ui/Switch';
import { BUTTON_SECONDARY } from '../ui/styles';
import { ADVICE_HINTS, QUALITY_HINTS } from '../vision/quality';
import { CameraPreview } from './CameraPreview';
import { countCopiesEnabled, setCountCopiesEnabled } from './copies';
import { filesFromDrop, importable } from './importFiles';
import { ImportPanel } from './ImportPanel';
import { milestoneCrossed } from './milestones';
import { copyRecent, pushRecent, removeRecent, undoRecent, useRecentScans, type RecentScan } from './recentScans';
import { ScanSettings, settingsSummary } from './ScanSettings';
import { SpeedTestPanel } from './SpeedTestPanel';
import { TestLogPanel } from './TestLogPanel';
import { useCamera, type Torch } from './useCamera';
import { imports, useImport } from './useImport';
import { useWakeLock } from './useWakeLock';

/** Time between live frames. Detection takes a fraction of it; OCR runs only on steady frames. */
const FRAME_INTERVAL_MS = 120;
/** How long the last card's name stays in the big status line before the live hint returns. */
/** How long "Removed X · Undo" offers to put a card back. */
const REMOVED_MS = 6000;
const LAST_CARD_MS = 4000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function liveHint(frame: FrameOutcome | null, torch: Torch, canCopy = false): string {
  // No outline, or one that holds no card (an empty box's floor).
  if (!frame?.corners || frame.phase === 'empty') return 'Slide a card into view. A plain background that contrasts with the cards works best.';
  const issue = frame.issues[0];
  if (issue === 'too-dark' && torch.supported && !torch.on) return 'Too dark: turn on the flashlight, or add light.';
  // Seen at a steep angle, the far edge is stretched when the card is straightened: it looks
  // blurry however still the phone is.
  if (issue === 'blurry' && frame.advice.includes('tilted')) return ADVICE_HINTS.tilted;
  if (issue) return QUALITY_HINTS[issue];
  // A reflection doesn't stop the read, but it costs the artwork match: say what causes it while
  // the card is lined up (not after, or it would nag on every card when the flashlight is needed).
  if (frame.advice.includes('hotspot') && frame.phase !== 'read') {
    return torch.on ? 'Glare from the flashlight: turn it off, or light the cards from the side.' : ADVICE_HINTS.hotspot;
  }
  // An identical copy put straight on top looks like the same card, so say how to count one.
  if (frame.phase === 'read') {
    return canCopy
      ? 'Next card: put it on top. Another copy of this one: take it away first, or tap +1.'
      : 'Next card: put it on top. Another copy of this one: take it away first.';
  }
  if (frame.advice.includes('tilted')) return ADVICE_HINTS.tilted;
  if (frame.phase !== 'reading') return 'Hold still…';
  return frame.advice.includes('dim') && torch.supported && !torch.on ? 'Reading… More light would help: try the flashlight.' : 'Reading…';
}

/** Frames per second, smoothed. */
function useFrameRate(frame: FrameOutcome | null): number {
  const last = useRef<number | null>(null);
  const [rate, setRate] = useState(0);
  useEffect(() => {
    if (!frame) return;
    const now = performance.now();
    if (last.current !== null) {
      const instant = 1000 / Math.max(1, now - last.current);
      setRate((previous) => (previous ? previous * 0.8 + instant * 0.2 : instant));
    }
    last.current = now;
  }, [frame]);
  return rate;
}

/** Cards per minute over the last few scans, for the debug readout. */
function scanRate(recent: readonly RecentScan[]): number | null {
  if (recent.length < 3) return null;
  const span = recent[0]!.at - recent[recent.length - 1]!.at;
  return span > 0 ? ((recent.length - 1) / span) * 60_000 : null;
}

function LiveDebug({
  frame,
  rate,
  read,
  recent,
  repeats,
}: {
  frame: FrameOutcome | null;
  rate: number;
  read: Record<string, number> | null;
  recent: readonly RecentScan[];
  /** Reads that found the card already counted (glare, shimmer), so counted nothing. */
  repeats: number;
}) {
  if (!frame) return null;
  const metrics = frame.metrics;
  const perMinute = scanRate(recent);
  return (
    <div data-testid="debug-live" className="font-mono text-xs break-words text-zinc-400">
      <p>
        {frame.frame.width}×{frame.frame.height} · {rate.toFixed(1)} fps · {formatTimings(frame.timings)} ms
        {metrics &&
          ` · tilt ${Math.round(metrics.tilt)}° · light ${Math.round(metrics.brightness)} · noise ${metrics.noise.toFixed(1)} · sharp ${Math.round(metrics.sharpness)}` +
            (metrics.hotspot ? ` · glare ${(metrics.hotspot * 100).toFixed(1)}%` : '')}
        {` · ${frame.phase}`}
      </p>
      {read && <p data-testid="debug-read">last read: {formatTimings(read)} ms{perMinute ? ` · ${perMinute.toFixed(0)} cards/min` : ''}</p>}
      {repeats > 0 && <p data-testid="debug-repeats">same card read again, not counted: {repeats}×</p>}
    </div>
  );
}

function Outline({ frame }: { frame: FrameOutcome | null }) {
  if (!frame?.corners) return null;
  const good = frame.issues.length === 0;
  return (
    // Same scaling as the video's object-contain, so the outline sits on the card.
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${frame.frame.width} ${frame.frame.height}`}
      preserveAspectRatio="xMidYMid meet"
    >
      <polygon
        points={frame.corners.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke={frame.phase === 'read' ? '#a1a1aa' : good ? '#34d399' : '#fbbf24'}
        strokeWidth={Math.max(frame.frame.width, frame.frame.height) / 200}
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A coloured ring that flashes over the camera: green when a card is added, amber when it needs review. */
function Flash({ flash }: { flash: { kind: RecentScan['kind']; key: number } | null }) {
  if (!flash) return null;
  return (
    <div
      key={flash.key}
      aria-hidden="true"
      data-testid="scan-flash"
      className={`scan-flash pointer-events-none absolute inset-0 rounded-[1.375rem] ring-[10px] ring-inset ${flash.kind === 'added' ? 'ring-emerald-400' : 'ring-amber-400'}`}
    />
  );
}

const CONFETTI = [
  { dx: '-70px', dy: '-60px', spin: '200deg', color: 'bg-amber-300' },
  { dx: '80px', dy: '-70px', spin: '-160deg', color: 'bg-accent' },
  { dx: '110px', dy: '10px', spin: '260deg', color: 'bg-sky-300' },
  { dx: '-110px', dy: '20px', spin: '-220deg', color: 'bg-emerald-300' },
  { dx: '40px', dy: '80px', spin: '180deg', color: 'bg-pink-400' },
  { dx: '-40px', dy: '75px', spin: '-200deg', color: 'bg-amber-300' },
  { dx: '0px', dy: '-90px', spin: '120deg', color: 'bg-emerald-300' },
  { dx: '120px', dy: '-30px', spin: '-90deg', color: 'bg-pink-400' },
];

/** "50 cards!" with a burst of confetti over the camera. */
function Milestone({ milestone }: { milestone: { count: number; key: number } | null }) {
  if (!milestone) return null;
  return (
    <div key={milestone.key} aria-hidden="true" className="pointer-events-none absolute inset-0 z-10">
      <div className="absolute top-1/2 left-1/2">
        {CONFETTI.map((piece, index) => (
          <span
            key={index}
            className={`confetti absolute size-2.5 rounded-sm ${piece.color}`}
            style={{ '--dx': piece.dx, '--dy': piece.dy, '--spin': piece.spin } as CSSProperties}
          />
        ))}
      </div>
      <p className="milestone-pop absolute top-1/2 left-1/2 rounded-2xl bg-accent px-5 py-2.5 font-display text-3xl font-bold whitespace-nowrap text-accent-ink shadow-lg">
        {milestone.count} cards!
      </p>
    </div>
  );
}

/** The last few cards scanned. Tap one to choose it for Undo (or, waiting for review, to open it). */
function RecentStrip({
  recent,
  selected,
  onSelect,
}: {
  recent: readonly RecentScan[];
  selected: RecentScan | null;
  onSelect: (entry: RecentScan) => void;
}) {
  if (recent.length === 0) return null;
  return (
    <ol aria-label="Last cards scanned" className="flex gap-2">
      {recent.map((entry) => {
        const label = entry.name ?? 'Unreadable card';
        const chosen = selected?.id === entry.id;
        return (
          <li key={entry.id} className="w-[3.6rem] flex-none">
            <button
              type="button"
              aria-pressed={chosen}
              onClick={() => onSelect(entry)}
              aria-label={entry.kind === 'review' ? `${label}, waiting for review` : `${label}${entry.code ? `, ${entry.code}` : ''}, added`}
              className={`relative block w-full overflow-hidden rounded-md ring-2 transition ${
                entry.kind === 'added' ? 'ring-emerald-400/80' : 'ring-amber-400/90'
              } ${chosen ? 'ring-offset-2 ring-offset-[#121216]' : 'opacity-80'}`}
            >
              <span className="sr-only">{label}</span>
              {entry.thumb ? (
                <img src={entry.thumb} alt="" className="aspect-[488/680] w-full bg-zinc-800 object-cover" />
              ) : (
                <span className="block aspect-[488/680] w-full bg-zinc-800" />
              )}
              <span
                className={`absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full text-[10px] font-bold ${
                  entry.kind === 'added' ? 'bg-emerald-400 text-zinc-950' : 'bg-amber-400 text-zinc-950'
                }`}
              >
                {entry.kind === 'added' ? '✓' : '?'}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** A computer's browser that can pick a whole folder (phones can't, or only awkwardly). */
function canPickFolders(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia?.('(pointer: fine)').matches) return false;
  return 'webkitdirectory' in document.createElement('input');
}

export function Scanner({
  batch,
  cardCount,
  reviewCount,
  onOpenReview,
}: {
  batch: Batch | null;
  /** Cards in the batch, for the counter. */
  cardCount: number;
  /** Scanned cards in the batch waiting for review. */
  reviewCount: number;
  /** Go to the review queue, at this card when given. */
  onOpenReview: (reviewId?: string) => void;
}) {
  const [copies, setCopies] = useState(() => countCopiesEnabled());
  const recognizer = useRecognizer(batch?.game ?? DEFAULT_GAME, batch?.settings.lockSets ?? [], copies, batch?.settings.defaultLang ?? '');
  const { cameraChanged } = recognizer;
  // The camera re-exposes when the flashlight switches: live mode holds the card in view meanwhile.
  const camera = useCamera(
    useCallback(
      (on: boolean, done: boolean) => {
        cameraChanged();
        if (done) logFlashlight(on);
      },
      [cameraChanged],
    ),
  );
  const videoRef = useRef<HTMLVideoElement>(null);
  const [frame, setFrame] = useState<FrameOutcome | null>(null);
  const [lastRead, setLastRead] = useState<Record<string, number> | null>(null);
  const [repeats, setRepeats] = useState(0);
  const [last, setLast] = useState<{ entry: RecentScan } | null>(null);
  const [flash, setFlash] = useState<{ kind: RecentScan['kind']; key: number } | null>(null);
  const [photoReview, setPhotoReview] = useState<{ review: ReviewItem; debug: string } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [debug, setDebug] = useState(() => debugEnabled());
  const [sharper, setSharper] = useState(() => cameraResolution() === 1080);
  const [sound, setSound] = useState<SoundMode>(() => soundMode());
  const [tipDismissed, setTipDismissed] = useState(() => soundTipDismissed());
  // Bumped when the last card's line should give way to the live hint again.
  const [, setTick] = useState(0);
  const rate = useFrameRate(frame);
  const recent = useRecentScans(batch?.id ?? null);
  const [photoState, setPhotoState] = useState<'idle' | 'reading' | 'no-card' | 'failed'>('idle');
  /** A photo of several cards: what became of them, and pictures of the outlines that named no card. */
  const [several, setSeveral] = useState<{ found: number; added: number; review: number; partial: number; unread: Blob[]; key: number } | null>(null);
  const importView = useImport();
  const importInputRef = useRef<HTMLInputElement>(null);
  const [importRefused, setImportRefused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [folders] = useState(canPickFolders);
  const photoId = useId();
  const importId = useId();
  const folderId = useId();
  const [photoMenu, setPhotoMenu] = useState(false);
  const [sheet, setSheet] = useState<'batch' | 'scanner' | null>(null);
  /** The card chosen in the strip for Undo; the newest when none (or it has gone). */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const newestId = recent[0]?.id;
  useEffect(() => setSelectedId(null), [newestId]);
  /** "50 cards!" for a moment when the count passes a milestone (not when a batch opens). */
  const [milestone, setMilestone] = useState<{ count: number; key: number } | null>(null);
  const countRef = useRef<{ batchId: string | null; total: number } | null>(null);
  useEffect(() => {
    const now = { batchId: batch?.id ?? null, total: cardCount + reviewCount };
    const before = countRef.current;
    countRef.current = now;
    if (!before || before.batchId !== now.batchId) return;
    const hit = milestoneCrossed(before.total, now.total);
    if (hit) setMilestone({ count: hit, key: Date.now() });
  }, [batch?.id, cardCount, reviewCount]);
  useEffect(() => {
    if (!milestone) return;
    const timer = setTimeout(() => setMilestone(null), 1900);
    return () => clearTimeout(timer);
  }, [milestone]);
  const streaming = camera.state.status === 'live';
  useWakeLock(streaming);
  // The camera starting again (back from another tab, or after Stop camera) sees the card read
  // last anew: live mode holds it while the camera exposes, then reads it once as a check.
  useEffect(() => {
    if (streaming && recognizer.status === 'ready') cameraChanged();
  }, [streaming, recognizer.status, cameraChanged]);
  const { live, photo, again } = recognizer;
  const photoReviewRef = useRef<HTMLElement>(null);
  const photoReviewId = photoReview?.review.id;
  // Bring a photo's review into view once, when it appears.
  useEffect(() => {
    if (photoReviewId) photoReviewRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [photoReviewId]);
  // The loop outlives renders; it reads the batch (and its settings) from here.
  const batchRef = useRef(batch);
  batchRef.current = batch;

  // The camera's flashlight, for the test log's settings.
  const torchRef = useRef(camera.torch.on);
  torchRef.current = camera.torch.on;
  /** The settings a scan was made with, for the test log. */
  const logSettings = useCallback((target: Batch): TestLogSettings => ({
    camera: cameraResolution(),
    flashlight: torchRef.current,
    lockSets: target.settings.lockSets ?? [],
    foil: target.settings.foil === true,
    lang: target.settings.defaultLang,
    condition: target.settings.defaultCondition,
    sound: soundMode(),
  }), []);

  /** A read of the card already counted (glare, shimmer): nothing is filed, but the test log keeps it. */
  const logRepeat = useCallback((repeat: { result: ScanResult; why: string }, timings: Record<string, number>, live: TestLogLive | null) => {
    const target = batchRef.current;
    if (!target || !testLogEnabled()) return;
    void recordRead({
      id: crypto.randomUUID(),
      source: 'live',
      scan: repeat.result,
      outcome: logOutcome({ kind: 'same-card', why: repeat.why }),
      settings: logSettings(target),
      timings,
      live,
    });
  }, [logSettings]);

  /** The last card live mode filed: a much surer re-read of it may stand in for it. */
  const lastLiveRef = useRef<RecentScan | null>(null);
  /** Recent live reads by the worker's number for them, for a later read to stand in for (see `supersede`). */
  const liveBySeqRef = useRef(new Map<number, RecentScan>());

  /**
   * Files a scanned card: into the batch or the review queue, with sound,
   * vibration and a flash. `replaces`: the scan id of the read it stands in for.
   */
  const file = useCallback(async (scan: ScanResult, source: 'live' | 'photo', timings: Record<string, number>, live: TestLogLive | null = null, replaces?: string, seq?: number, quiet = false) => {
    const target = batchRef.current;
    if (!target) return null;
    try {
      const scanId = crypto.randomUUID();
      const outcome = await intake(target, scan, source, scanId);
      if (testLogEnabled()) void recordRead({ id: scanId, source, scan, outcome: logOutcome(outcome), settings: logSettings(target), timings, live });
      if (replaces) logEvent({ type: 'replaced', readIds: [replaces, scanId] });
      const best = scan.printings[0]?.printing;
      const sure = scan.nameConfidence >= UNREADABLE_BELOW;
      const entry = pushRecent({
        batchId: target.id,
        kind: outcome.kind === 'added' ? 'added' : 'review',
        source,
        name: outcome.kind === 'added' ? (outcome.printing.printedName ?? outcome.printing.exportName ?? outcome.printing.name) : sure ? (scan.names[0] ?? null) : null,
        code: outcome.kind === 'added' ? printingCode(outcome.printing) : best && sure ? printingCode(best) : null,
        ...(outcome.kind === 'added' ? { itemId: outcome.itemId } : { reviewId: outcome.review.id }),
        scanId,
        card: scan.card,
      });
      if (source === 'live') lastLiveRef.current = entry;
      if (seq !== undefined) {
        const bySeq = liveBySeqRef.current;
        bySeq.set(seq, entry);
        for (const old of [...bySeq.keys()]) if (old < seq - 30) bySeq.delete(old);
      }
      setLast({ entry });
      setSaveFailed(false);
      // Several cards from one photo get one sound and flash between them (see onPhoto).
      if (!quiet) {
        setFlash((previous) => ({ kind: entry.kind, key: (previous?.key ?? 0) + 1 }));
        cue(entry.kind);
      }
      return { outcome, scanId };
    } catch {
      setSaveFailed(true);
      return null;
    }
  }, [logSettings]);

  /**
   * The card already counted, read again much more surely than the read it was
   * counted as (round 10: a foil Constable Odo stayed a junk review while a
   * re-read named it at 0.90): that review, if it still waits, is taken out and
   * the new read filed in its place, added if it clears the bar.
   */
  const upgrade = useCallback(async (repeat: { result: ScanResult; why: string }, timings: Record<string, number>, live: TestLogLive | null, seq?: number) => {
    const previous = lastLiveRef.current;
    const target = batchRef.current;
    const waiting = previous?.kind === 'review' && previous.reviewId && previous.batchId === target?.id ? await getReview(previous.reviewId) : undefined;
    if (!previous || !waiting) {
      logRepeat(repeat, timings, live);
      return null;
    }
    // Filed first: if saving fails, the first read's review is still there (QA M5).
    const filed = await file(repeat.result, 'live', timings, live, previous.scanId, seq);
    if (!filed) return null;
    await discardReview(waiting.id);
    removeRecent(previous.id);
    return filed;
  }, [file, logRepeat]);

  /**
   * Junk reads of pieces of the card just filed (its text or art box, read as
   * no card in particular) are taken out of the review queue, if they still
   * wait: the card itself is what was scanned (round 11: 49 such reviews from
   * hard foils). Each is logged as replaced by the new read.
   */
  const supersede = useCallback(async (seqs: readonly number[], by: { scanId: string } | null) => {
    const target = batchRef.current;
    if (!by || !target) return;
    const byScanId = by.scanId;
    for (const seq of seqs) {
      const entry = liveBySeqRef.current.get(seq);
      if (!entry || entry.kind !== 'review' || !entry.reviewId || entry.batchId !== target.id) continue;
      const waiting = await getReview(entry.reviewId);
      if (!waiting) continue;
      await discardReview(waiting.id);
      removeRecent(entry.id);
      liveBySeqRef.current.delete(seq);
      if (entry.scanId) logEvent({ type: 'replaced', readIds: [entry.scanId, byScanId] });
    }
  }, []);

  // The frame the worker is working on, if any: a loop started while it is still being read waits for it.
  const inFlightRef = useRef<Promise<unknown> | null>(null);
  useEffect(() => {
    if (recognizer.status !== 'ready' || !streaming || photoState === 'reading') return;
    let stopped = false;
    void (async () => {
      // A loop stopped by a re-render may still have a frame being read: never read two at once.
      await inFlightRef.current;
      while (!stopped) {
        const started = performance.now();
        const video = videoRef.current;
        try {
          const call = video ? live(video) : Promise.resolve(null);
          inFlightRef.current = call.catch(() => null);
          const outcome = await call;
          // A read card is filed even when this loop has been stopped meanwhile: the worker has counted it.
          if (outcome?.result) {
            setLastRead(outcome.timings);
            const supersedes = outcome.supersedes;
            void file(outcome.result, 'live', outcome.timings, outcome.liveRead ?? null, undefined, outcome.seq).then((filed) => (supersedes ? supersede(supersedes, filed) : undefined));
          } else if (outcome?.sameCard) {
            setLastRead(outcome.timings);
            setRepeats((count) => count + 1);
            if (outcome.repeat && outcome.upgrade) {
              const supersedes = outcome.supersedes;
              void upgrade(outcome.repeat, outcome.timings, outcome.liveRead ?? null, outcome.seq).then((filed) => (supersedes ? supersede(supersedes, filed) : undefined));
            } else if (outcome.repeat) logRepeat(outcome.repeat, outcome.timings, outcome.liveRead ?? null);
          }
          if (outcome?.quiet) logQuiet(outcome.quiet.ms, outcome.quiet.frames, outcome.quiet.summary, outcome.quiet.picture);
          if (outcome?.gone) logGone(outcome.gone.card, outcome.gone.moved, outcome.gone.frames);
          if (stopped) break;
          // A dropped frame (another was still being read) has nothing to show.
          if (outcome && !outcome.busy) setFrame(outcome);
        } catch {
          // A dropped frame is harmless: the next one is a fresh try.
        }
        await sleep(Math.max(0, FRAME_INTERVAL_MS - (performance.now() - started)));
      }
    })();
    return () => {
      stopped = true;
    };
  }, [recognizer.status, streaming, photoState, live, file, logRepeat, upgrade, supersede]);

  // The big status line shows the last card for a few seconds, then the live hint again.
  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => setTick((tick) => tick + 1), LAST_CARD_MS + 50);
    return () => clearTimeout(timer);
  }, [last]);

  const onPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    unlockAudio();
    setPhotoReview(null);
    setSeveral(null);
    setPhotoState('reading');
    try {
      const outcome = await photo(chosen);
      if (outcome?.several) {
        setLastRead(outcome.timings);
        let added = 0;
        let review = 0;
        for (const result of outcome.several.results) {
          const filed = (await file(result, 'photo', outcome.timings, null, undefined, undefined, true))?.outcome;
          if (filed?.kind === 'added') added += 1;
          else if (filed) review += 1;
        }
        const kind = review > 0 || outcome.several.unread.length > 0 ? 'review' : 'added';
        setFlash((previous) => ({ kind, key: (previous?.key ?? 0) + 1 }));
        cue(kind);
        setSeveral({ found: added + review, added, review, partial: outcome.several.results.filter((result) => result.partial).length, unread: outcome.several.unread, key: Date.now() });
        setPhotoState('idle');
      } else if (outcome?.result) {
        setLastRead(outcome.timings);
        const filed = (await file(outcome.result, 'photo', outcome.timings))?.outcome;
        if (filed?.kind === 'review') {
          setPhotoReview({
            review: filed.review,
            debug: `${formatTimings(outcome.timings)} ms · confidence ${outcome.result.confidence.toFixed(2)} (name ${outcome.result.nameConfidence.toFixed(2)})`,
          });
        }
        setPhotoState('idle');
      } else {
        setPhotoState('no-card');
      }
    } catch {
      setPhotoState('failed');
    }
  };

  /** Another batch's import still running: this batch can't start one until it finishes or is cancelled. */
  const importBusyElsewhere = Boolean(imports.active && importView && importView.job.batchId !== batch?.id);
  const canImport = recognizer.status === 'ready' && Boolean(batch) && !importBusyElsewhere;

  const startImport = (files: Iterable<File>) => {
    const target = batchRef.current;
    const chosen = importable(files);
    if (!target || chosen.length === 0) return;
    setImportRefused(false);
    imports.start(target, chosen).catch(() => setImportRefused(true));
  };

  const onImport = (event: ChangeEvent<HTMLInputElement>) => {
    // Copied before the input is cleared: clearing it empties its file list.
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    startImport(files);
  };

  /** The outlines of a photo of several that named no card, to the review queue as unreadable cards. */
  const reviewUnread = async () => {
    const target = batchRef.current;
    const pending = several;
    if (!target || !pending) return;
    try {
      for (const picture of pending.unread) {
        await intake(
          target,
          { decision: 'review', names: [], printings: [], nameConfidence: 0, confidence: 0, titleText: '', collectorText: '', advice: [], gaveUp: false, guessedOutline: false, card: picture },
          'photo',
        );
      }
      setSeveral((now) => (now && now.key === pending.key ? { ...now, found: now.found + now.unread.length, review: now.review + now.unread.length, unread: [] } : now));
    } catch {
      setSaveFailed(true);
    }
  };

  /** "Removed X · Undo": a card just taken out with Undo, and how to put it back, for a few seconds. */
  const [removed, setRemoved] = useState<{ name: string; putBack: () => Promise<void>; key: number } | null>(null);
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), REMOVED_MS);
    return () => clearTimeout(timer);
  }, [removed]);
  const undo = (entry: RecentScan) => {
    if (photoReview && entry.reviewId === photoReview.review.id) setPhotoReview(null);
    if (last?.entry.id === entry.id) setLast(null);
    void undoRecent(entry).then(
      (putBack) => setRemoved(putBack ? { name: entry.name ?? 'the unreadable card', putBack, key: Date.now() } : null),
      () => setSaveFailed(true),
    );
  };

  /** "+1": one more copy of the card just added, with the same sound and flash as a scan. */
  const copy = (entry: RecentScan) => {
    void copyRecent(entry).then(
      (added) => {
        if (!added) return;
        setLast({ entry: added });
        setFlash((previous) => ({ kind: 'added', key: (previous?.key ?? 0) + 1 }));
        cue('added');
      },
      () => setSaveFailed(true),
    );
  };

  /** "Wrong? Read again": take the card live mode read last back out (not a +1 copy of it, QA L-g) and read the card in view afresh. */
  const readAgain = () => {
    const read = recent.find((entry) => !entry.copy);
    if (read?.source === 'live') undo(read);
    again();
  };

  const showingLast = last && last.entry.batchId === batch?.id && performance.now() - last.entry.at < LAST_CARD_MS;
  const total = cardCount + reviewCount;
  const newestLive = recent[0]?.source === 'live' ? recent[0] : null;
  const newest = recent[0] ?? null;
  // The card Undo (and +1) act on: the newest, unless another was tapped in the strip.
  const selected = recent.find((entry) => entry.id === selectedId) ?? newest;
  const copyable = selected !== null && selected === newest && selected.kind === 'added' && Boolean(selected.itemId);
  const hint = streaming && recognizer.status === 'ready' ? liveHint(frame, camera.torch, recent[0]?.kind === 'added') : null;
  const importing = imports.active && importView?.job.batchId === batch?.id;
  const ready = recognizer.status === 'ready';

  /** What just happened (announced), and what to do now. On the camera while it runs; under it otherwise. */
  const status = (
    <div className="flex flex-col gap-0.5">
      {/* Only cards filed are announced; the hint changes too often to read out. */}
      <div role="status" aria-live="polite">
        {showingLast && (
          <p className={`flex items-center gap-2 font-semibold ${streaming ? 'text-[15px] leading-snug' : 'text-xl'} ${last.entry.kind === 'added' ? 'text-emerald-300' : 'text-amber-300'}`}>
            {last.entry.kind === 'added' && <Icon name="check" size={20} strokeWidth={2.6} />}
            <span className="min-w-0">
              {last.entry.kind === 'added'
                ? `Added ${last.entry.name}${last.entry.code ? ` · ${last.entry.code}` : ''}`
                : last.entry.name
                  ? `Check later: ${last.entry.name}?`
                  : "Couldn't read that one: it's waiting in Review"}
            </span>
          </p>
        )}
      </div>
      {hint && <p className={showingLast ? 'text-xs text-zinc-300' : 'text-sm leading-snug font-medium text-zinc-50'}>{hint}</p>}
    </div>
  );

  return (
    // Any tap here may unlock sound: browsers only allow audio that a tap started. A touch counts
    // as one when it ends (pointerup), not when it starts.
    <div
      className={`flex flex-col gap-3 ${dragging ? 'rounded-xl outline-2 outline-offset-4 outline-accent outline-dashed' : ''}`}
      onPointerUp={unlockAudio}
      onKeyDown={unlockAudio}
      // On a computer, photos or a folder dropped anywhere on the Scan tab are imported.
      onDragOver={(event) => {
        if (!canImport || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragging(false);
      }}
      onDrop={(event) => {
        setDragging(false);
        if (!canImport || !event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        // Read straight away: the dropped items are only readable during the event.
        void filesFromDrop(event.dataTransfer).then(startImport);
      }}
    >
      {recognizer.status === 'loading' && (
        <p role="status" className="text-sm text-zinc-400">
          Getting the card reader ready. The first time, this downloads about 3 MB.
        </p>
      )}
      {recognizer.status === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-amber-300">
          <p>The card reader couldn't start. Check your connection and try again.</p>
          <button type="button" onClick={recognizer.retry} className={BUTTON_SECONDARY}>
            Try again
          </button>
        </div>
      )}

      <CameraPreview
        camera={camera}
        videoRef={videoRef}
        onStart={unlockAudio}
        // The tabs, the buttons and the strip of cards under the camera fit beside it on a phone.
        maxHeight="max(36vh, calc(100dvh - 21rem))"
        overlay={
          <>
            <Outline frame={frame} />
            <Flash flash={flash} />
            <div className="pointer-events-none absolute inset-x-3 bottom-3 pr-14">
              <div className="rounded-2xl bg-black/70 px-3 py-2 backdrop-blur-sm">{status}</div>
            </div>
          </>
        }
        badges={
          <>
            <p className="pointer-events-none absolute top-3 left-3 z-10 flex items-baseline gap-1.5 rounded-2xl bg-black/70 px-3 pt-1 pb-1.5 backdrop-blur-sm">
              <span
                data-testid="scan-counter"
                key={flash?.key}
                className={`font-display text-[2.6rem] leading-none font-bold tracking-tight tabular-nums ${flash ? 'scan-bump' : ''} ${
                  flash?.kind === 'added' && showingLast ? 'text-emerald-300' : 'text-white'
                }`}
              >
                {total}
              </span>
              <span className="text-sm text-zinc-300">{total === 1 ? 'card' : 'cards'}</span>
            </p>
            {reviewCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenReview()}
                className="absolute top-3.5 right-3 z-10 flex min-h-10 items-center gap-1 rounded-full bg-amber-400 px-3.5 text-sm font-semibold text-zinc-950 hover:bg-amber-300"
              >
                {reviewCount} to review
                <Icon name="chevron" size={16} strokeWidth={2.6} />
              </button>
            )}
            <Milestone milestone={milestone} />
          </>
        }
        controls={
          // A switch, so its state reads at a glance: lit with sound waves when on, struck through when off.
          <label
            className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-full bg-zinc-900/85 py-1 pr-1.5 pl-3 text-sm font-semibold transition-colors ${
              sound === 'off' ? 'text-zinc-400' : 'text-accent-strong'
            }`}
          >
            <SpeakerIcon off={sound === 'off'} />
            Sound
            <Switch
              checked={sound !== 'off'}
              onChange={(on) => {
                const next: SoundMode = on ? 'on' : 'off';
                setSoundMode(next);
                setSound(next);
                unlockAudio();
              }}
            />
          </label>
        }
      />

      {!streaming && showingLast && status}

      {/* The batch's settings in one line, photos, and the scanner's own settings. */}
      <div className="flex gap-2">
        {batch && (
          <button
            type="button"
            onClick={() => setSheet('batch')}
            aria-label={`Batch settings: ${settingsSummary(batch)}`}
            className={`press flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border bg-zinc-900 px-3.5 text-left text-sm font-medium ${
              batch.settings.lockSets?.length || batch.settings.foil ? 'border-accent/60' : 'border-zinc-800'
            }`}
          >
            <span className="text-accent">
              <Icon name="sliders" size={18} strokeWidth={2.2} />
            </span>
            <span className="truncate">{settingsSummary(batch)}</span>
          </button>
        )}
        <div className="relative">
          <button
            type="button"
            aria-label="Add from photos"
            aria-expanded={photoMenu}
            onClick={() => setPhotoMenu((open) => !open)}
            className={`press flex size-11 items-center justify-center rounded-xl border ${photoMenu ? 'border-accent bg-accent-soft text-accent' : 'border-zinc-800 bg-zinc-900 text-zinc-100'}`}
          >
            <Icon name="photo" size={20} />
          </button>
          {photoMenu && (
            <div className="menu-grow absolute right-0 bottom-full z-20 mb-2 flex w-64 flex-col gap-1 rounded-2xl border border-zinc-800 bg-[#1c1c22] p-2 shadow-xl">
              <label htmlFor={photoId} onClick={() => setTimeout(() => setPhotoMenu(false))} className={`flex min-h-11 items-center rounded-lg px-3 text-sm font-medium hover:bg-zinc-800 ${ready ? 'cursor-pointer' : 'pointer-events-none opacity-60'}`}>
                Scan a photo
              </label>
              <label htmlFor={importId} onClick={() => setTimeout(() => setPhotoMenu(false))} className={`flex min-h-11 items-center rounded-lg px-3 text-sm font-medium hover:bg-zinc-800 ${canImport ? 'cursor-pointer' : 'pointer-events-none opacity-60'}`}>
                {importing ? 'Import more photos' : 'Import photos'}
              </label>
              {folders && (
                <label htmlFor={folderId} onClick={() => setTimeout(() => setPhotoMenu(false))} className={`flex min-h-11 items-center rounded-lg px-3 text-sm font-medium hover:bg-zinc-800 ${canImport ? 'cursor-pointer' : 'pointer-events-none opacity-60'}`}>
                  Import a folder
                </label>
              )}
              <p className="px-3 pt-1 pb-1.5 text-xs leading-relaxed text-zinc-400">
                Import reads many photos one after another{folders ? ', or drop them here' : ''}: from Photos, Files, or a scanner’s pages.
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label="Scanner settings"
          onClick={() => setSheet('scanner')}
          data-open={sheet === 'scanner' ? '' : undefined}
          className="press gear-turn flex size-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-100"
        >
          <Icon name="gear" size={20} />
        </button>
        {/* Always here (the menu only points at them), so a photo can be picked however the menu was closed. */}
        <input
          id={photoId}
          type="file"
          accept="image/*"
          aria-label="Scan a photo"
          className="sr-only"
          disabled={!ready}
          onChange={(event) => {
            setPhotoMenu(false);
            void onPhoto(event);
          }}
        />
        <input
          id={importId}
          ref={importInputRef}
          type="file"
          accept="image/*"
          multiple
          aria-label="Import photos"
          className="sr-only"
          disabled={!canImport}
          onChange={(event) => {
            setPhotoMenu(false);
            onImport(event);
          }}
        />
        {folders && (
          <input
            id={folderId}
            ref={(input) => input?.setAttribute('webkitdirectory', '')}
            type="file"
            multiple
            aria-label="Import a folder"
            className="sr-only"
            disabled={!canImport}
            onChange={(event) => {
              setPhotoMenu(false);
              onImport(event);
            }}
          />
        )}
      </div>

      {(recent.length > 0 || selected) && (
        <div className="flex flex-col gap-2.5">
          <RecentStrip recent={recent} selected={selected} onSelect={(entry) => setSelectedId(entry.id)} />
          {selected && (
            <div className="flex gap-2">
              {copyable && (
                <button
                  type="button"
                  onClick={() => copy(selected)}
                  aria-label={`One more ${selected.name ?? 'card'}`}
                  className="flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1 rounded-xl bg-accent px-3 text-base font-semibold text-accent-ink hover:bg-accent-strong"
                >
                  <span className="flex-none">+1</span>
                  <span className="truncate">{selected.name}</span>
                </button>
              )}
              {selected.kind === 'review' && (
                <button
                  type="button"
                  onClick={() => onOpenReview(selected.reviewId)}
                  className="flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1 rounded-xl bg-amber-400 px-3 text-base font-semibold text-zinc-950 hover:bg-amber-300"
                >
                  <span className="truncate">Review {selected.name ?? 'it'}</span>
                  <Icon name="chevron" size={18} strokeWidth={2.6} />
                </button>
              )}
              <button
                type="button"
                onClick={() => undo(selected)}
                aria-label={`Undo ${selected.name ?? 'Unreadable card'}`}
                className={`min-h-12 min-w-0 rounded-xl bg-zinc-800 px-4 text-base text-zinc-100 hover:bg-zinc-700 ${copyable || selected.kind === 'review' ? 'flex-none' : 'flex-1 truncate'}`}
              >
                Undo {copyable || selected.kind === 'review' ? '' : (selected.name ?? 'last card')}
              </button>
            </div>
          )}
        </div>
      )}

      {importView && (
        <ImportPanel
          view={importView}
          activeBatchId={batch?.id ?? null}
          onPickAgain={canImport ? () => importInputRef.current?.click() : null}
          onOpenReview={() => onOpenReview()}
        />
      )}
      {importBusyElsewhere && <p className="text-xs text-amber-300">Another batch’s import is still running: it has to finish or be cancelled first.</p>}
      {importRefused && (
        <p role="alert" className="text-sm text-amber-300">
          Couldn’t start the import. Your browser’s storage may be full or blocked.
        </p>
      )}

      {/* Once, after the first card: the silent switch mutes the beeps, and the way round it is tucked away. */}
      {streaming && recent.length > 0 && sound === 'on' && !tipDismissed && silentSwitchMatters() && (
        <aside aria-label="Sound tip" className="flex flex-col gap-2 rounded-xl bg-zinc-800/60 p-3 text-sm text-zinc-200">
          <p>No beep? Your phone’s silent switch may be on. Manifest can beep anyway, though that pauses music.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setSoundMode('always');
                setSound('always');
                unlockAudio();
                dismissSoundTip();
                setTipDismissed(true);
              }}
              className={BUTTON_SECONDARY}
            >
              Beep even in silent mode
            </button>
            <button
              type="button"
              onClick={() => {
                dismissSoundTip();
                setTipDismissed(true);
              }}
              className={BUTTON_SECONDARY}
            >
              I hear it
            </button>
          </div>
        </aside>
      )}

      {saveFailed && (
        <p role="alert" className="text-sm text-amber-300">
          Couldn't save the last card. Your browser's storage may be full or blocked.
        </p>
      )}
      {!batch && <p className="text-sm text-amber-300">Cards can't be saved until on-device storage works.</p>}

      {removed && (
        <div role="status" className="fixed inset-x-0 bottom-[calc(var(--nav)+0.75rem)] z-30 px-4">
          <div className="mx-auto flex max-w-3xl items-center gap-3 rounded-xl bg-zinc-100 p-3 text-sm text-zinc-900 shadow-lg">
            <span className="min-w-0 flex-1 truncate">Removed {removed.name}</span>
            <button
              type="button"
              onClick={() => {
                const { putBack } = removed;
                setRemoved(null);
                void putBack().catch(() => setSaveFailed(true));
              }}
              className="min-h-11 rounded-lg px-3 font-semibold text-violet-800 hover:bg-zinc-200"
            >
              Undo
            </button>
          </div>
        </div>
      )}
      {streaming && newestLive && frame?.phase === 'read' && (
        <button type="button" onClick={readAgain} className={`${BUTTON_SECONDARY} self-start`}>
          Wrong? Read this card again
        </button>
      )}
      {streaming && debug && <LiveDebug frame={frame} rate={rate} read={lastRead} recent={recent} repeats={repeats} />}

      {photoState === 'reading' && <p className="text-sm text-zinc-400">Reading the photo…</p>}
      {several && (
        <div role="status" data-testid="photo-several" className="flex flex-col gap-2 rounded-xl bg-zinc-800/40 p-3 text-sm text-zinc-200">
          <p className="font-semibold">
            Found {several.found} cards in the photo: {several.added} added
            {several.review > 0 ? `, ${several.review} waiting in Review` : ''}.
          </p>
          {several.partial > 0 && (
            <p className="text-xs text-zinc-400">
              {several.partial === 1 ? '1 card is' : `${several.partial} cards are`} cut off by the photo’s edge, so {several.partial === 1 ? 'it waits' : 'they wait'} in Review
              to be checked.
            </p>
          )}
          {several.unread.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-xs text-zinc-400">
                {several.unread.length === 1 ? '1 more outline' : `${several.unread.length} more outlines`} named no card: an empty pocket, or a card
                it couldn’t read.
              </p>
              <button type="button" onClick={() => void reviewUnread()} className={BUTTON_SECONDARY}>
                Review {several.unread.length === 1 ? 'it' : 'them'} anyway
              </button>
            </div>
          )}
          {several.review > 0 && (
            <button type="button" onClick={() => onOpenReview()} className={`${BUTTON_SECONDARY} self-start`}>
              Review ›
            </button>
          )}
        </div>
      )}
      {photoState === 'no-card' && (
        <p role="alert" className="text-sm text-amber-300">
          Couldn't find a card in that photo. Its edges need to stand out: photograph one card on a plain background
          that contrasts with it, with the card in the middle and a little space around it.
        </p>
      )}
      {photoState === 'failed' && (
        <p role="alert" className="text-sm text-amber-300">
          That file couldn't be read as an image.
        </p>
      )}
      {!photoReview && debug && lastRead && !streaming && (
        <p data-testid="debug-result" className="font-mono text-xs break-words text-zinc-400">
          {formatTimings(lastRead)} ms
        </p>
      )}

      {photoReview && batch && (
        <section
          aria-label="Scan result"
          ref={photoReviewRef}
          className="flex scroll-mt-4 flex-col gap-3 rounded-xl bg-zinc-800/40 p-3"
        >
          <ReviewCard
            batch={batch}
            review={photoReview.review}
            pending={[]}
            keyboard={false}
            onResolved={() => {
              const entry = recent.find((candidate) => candidate.reviewId === photoReview.review.id);
              if (entry) removeRecent(entry.id);
              setPhotoReview(null);
            }}
          />
          <button type="button" onClick={() => setPhotoReview(null)} className={`${BUTTON_SECONDARY} self-start`}>
            Later: keep it in Review
          </button>
          {debug && (
            <p data-testid="debug-result" className="font-mono text-xs break-words text-zinc-400">
              {photoReview.debug}
            </p>
          )}
        </section>
      )}

      {batch && (
        <Sheet open={sheet === 'batch'} onClose={() => setSheet(null)} title="Batch settings">
          <p className="-mt-2 text-sm text-zinc-400">For the cards scanned into {batch.name}.</p>
          <ScanSettings batch={batch} />
        </Sheet>
      )}

      <Sheet open={sheet === 'scanner'} onClose={() => setSheet(null)} title="Scanner settings">
        <section aria-label="Sound" className="flex flex-col gap-1 text-xs text-zinc-400">
          {/* The label above, the select full width: beside it, it was wider than a 320 px screen. */}
          <label className="flex flex-col gap-1 text-sm font-medium text-zinc-200">
            Sound
            <select
              value={sound}
              onChange={(event) => {
                const next = event.target.value as SoundMode;
                setSoundMode(next);
                setSound(next);
                unlockAudio();
              }}
              className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-base font-normal text-zinc-100 sm:text-sm"
            >
              <option value="on">On (the silent switch mutes it)</option>
              <option value="always">On, even in silent mode (pauses music)</option>
              <option value="off">Off</option>
            </select>
          </label>
          <p>
            A high beep means the card was added; two lower notes mean it waits for review.
            {canVibrate() ? ' The phone also vibrates.' : ' This browser can’t vibrate (iPhones can’t from a web page), so the frame flashes instead.'}
          </p>
        </section>

        <section aria-label="Counting" className="flex flex-col gap-1 text-xs text-zinc-400">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm text-zinc-200">
            Count a copy put straight on top (testing)
            <Switch
              checked={copies}
              onChange={(on) => {
                setCountCopiesEnabled(on);
                setCopies(on);
              }}
            />
          </label>
          <p>
            Off: an identical copy counts once the card under it was taken away or covered by your hand for a moment, or
            with +1. On: putting it straight on top counts too, but nudging a card may then count it again.
          </p>
        </section>

        {/* For phone tests: a home-screen app has no address bar for ?debug=1. */}
        <details className="rounded-xl bg-zinc-800/40 text-xs text-zinc-400">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium text-zinc-200 select-none">Debugging</summary>
          <div className="flex flex-col gap-2 px-3 pb-3">
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={debug}
                onChange={(event) => {
                  setDebugEnabled(event.target.checked);
                  setDebug(event.target.checked);
                }}
              />
              Show timings
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={sharper}
                onChange={(event) => {
                  setCameraResolution(event.target.checked ? 1080 : 720);
                  setSharper(event.target.checked);
                }}
              />
              Sharper camera (1080p; slower, applies when the camera next starts)
            </label>
            <TestLogPanel />
            <SpeedTestPanel game={batch?.game ?? DEFAULT_GAME} />
          </div>
        </details>
      </Sheet>
    </div>
  );
}

/** A speaker: sound waves while on, crossed out while off (index.css's `.sound-waves`). */
function SpeakerIcon({ off }: { off: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-off={off ? '' : undefined}
      className="sound-waves flex-none"
    >
      <path d="M4 9h3l5-4v14l-5-4H4z" />
      <path className="wave" d="M15.5 9.5a3.5 3.5 0 0 1 0 5" />
      <path className="wave" d="M18 7a7 7 0 0 1 0 10" />
      <path className="slash" pathLength={1} d="M3 3l18 18" />
    </svg>
  );
}
