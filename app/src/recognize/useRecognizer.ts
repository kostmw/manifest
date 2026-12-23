import { transfer, wrap, type Remote } from 'comlink';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameId } from '../games/types';
import type { FrameOutcome, RecognizeWorker } from './recognize.worker';

export type RecognizerStatus = 'loading' | 'ready' | 'error';

/** Adds what the main thread spent: getting the pixels (`capture`), and the whole round trip (`wall`). */
function withMainThreadTimings(outcome: FrameOutcome, capture: number, started: number): FrameOutcome {
  return { ...outcome, timings: { capture, ...outcome.timings, wall: performance.now() - started } };
}

/**
 * The recognition worker, started the first time the scanner opens (so the
 * OCR download, about 3 MB once, happens only for people who scan) and then
 * kept while the app runs: its live session remembers the card read last, so
 * leaving the Scan tab and coming back doesn't count the card still lying
 * there again (QA H1). Leaving the tab still turns the camera off.
 *
 * One worker serves every game: it keeps each game's index once loaded, so a
 * bulk import into one game's batch goes on while the Scan tab reads
 * another's. A worker that never managed to load is dropped, so trying again
 * starts a new one.
 */
interface SharedWorker {
  worker: Worker;
  remote: Remote<RecognizeWorker>;
  /** Some game has loaded in it. */
  loaded: boolean;
  /** Live mode's game, and its load. */
  selected: { game: GameId; ready: Promise<void> } | null;
  /** Games loaded for imports and the speed test. */
  prepared: Map<GameId, Promise<void>>;
}

let shared: SharedWorker | null = null;

function sharedWorker(): SharedWorker {
  if (!shared) {
    const worker = new Worker(new URL('./recognize.worker.ts', import.meta.url), { type: 'module' });
    shared = { worker, remote: wrap<RecognizeWorker>(worker), loaded: false, selected: null, prepared: new Map() };
  }
  return shared;
}

/** Notes how a load went: `forget` lets the next attempt load again; a worker that never loaded is dropped. */
function watchLoad(entry: SharedWorker, load: Promise<void>, forget: () => void): void {
  load.then(
    () => {
      entry.loaded = true;
    },
    () => {
      forget();
      if (!entry.loaded && shared === entry) {
        entry.worker.terminate();
        shared = null;
      }
    },
  );
}

/** The shared worker with `game` as live mode's game, and its load. */
function selectGame(game: GameId): { remote: Remote<RecognizeWorker>; ready: Promise<void> } {
  const entry = sharedWorker();
  if (entry.selected?.game !== game) {
    const selected = { game, ready: entry.remote.load(game) };
    entry.selected = selected;
    watchLoad(entry, selected.ready, () => {
      if (entry.selected === selected) entry.selected = null;
    });
  }
  return { remote: entry.remote, ready: entry.selected!.ready };
}

/**
 * The shared recognition worker once `game` has loaded in it, for work that
 * outlives the Scan tab (bulk import) or reads no live frames (the speed
 * test). It leaves live mode's game as it is. Rejects if it fails to load.
 */
export async function loadedRecognizer(game: GameId): Promise<Remote<RecognizeWorker>> {
  const entry = sharedWorker();
  let ready = entry.prepared.get(game);
  if (!ready) {
    ready = entry.remote.prepare(game);
    entry.prepared.set(game, ready);
    watchLoad(entry, ready, () => entry.prepared.delete(game));
  }
  await ready;
  return entry.remote;
}

/** Loads the name list and OCR engine into the shared recognition worker (see sharedWorker). */
export function useRecognizer(game: GameId, lockSets: readonly string[] = [], countCopies = false, language = '') {
  const [status, setStatus] = useState<RecognizerStatus>('loading');
  const [attempt, setAttempt] = useState(0);
  const remoteRef = useRef<Remote<RecognizeWorker> | null>(null);

  useEffect(() => {
    const { remote, ready } = selectGame(game);
    let cancelled = false;
    setStatus('loading');
    ready.then(
      () => {
        if (cancelled) return;
        remoteRef.current = remote;
        setStatus('ready');
      },
      () => {
        if (!cancelled) setStatus('error');
      },
    );
    return () => {
      cancelled = true;
      remoteRef.current = null;
    };
  }, [game, attempt]);

  /** One live frame. Null when the recognizer isn't ready. */
  const live = useCallback(async (video: HTMLVideoElement): Promise<FrameOutcome | null> => {
    const remote = remoteRef.current;
    if (!remote || video.readyState < 2 || video.videoWidth === 0) return null;
    const started = performance.now();
    const bitmap = await createImageBitmap(video);
    const capture = performance.now() - started;
    return withMainThreadTimings(await remote.live(transfer(bitmap, [bitmap])), capture, started);
  }, []);

  const photo = useCallback(async (file: Blob): Promise<FrameOutcome | null> => {
    const remote = remoteRef.current;
    if (!remote) return null;
    const started = performance.now();
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const decode = performance.now() - started;
    return withMainThreadTimings(await remote.photo(transfer(bitmap, [bitmap])), decode, started);
  }, []);

  const again = useCallback(() => {
    void remoteRef.current?.again();
  }, []);

  /** The flashlight is switching: live mode holds the card read last while the camera re-exposes. */
  const cameraChanged = useCallback(() => {
    void remoteRef.current?.cameraChanged();
  }, []);

  // The batch's set lock, sent again whenever the worker (re)starts.
  const lockKey = lockSets.join(',');
  useEffect(() => {
    if (status === 'ready') void remoteRef.current?.setLock(lockKey ? lockKey.split(',') : []);
  }, [status, lockKey]);

  // The batch's language, also sent again whenever the worker (re)starts.
  useEffect(() => {
    if (status === 'ready') void remoteRef.current?.setLanguage(language);
  }, [status, language]);

  // Counting copies put on top, also sent again whenever the worker (re)starts.
  useEffect(() => {
    if (status === 'ready') void remoteRef.current?.setCountCopies(countCopies);
  }, [status, countCopies]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return { status, live, photo, again, cameraChanged, retry };
}
