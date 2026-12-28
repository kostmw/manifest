/**
 * The recognition worker: every bit of CV and OCR runs here, off the main
 * thread. Tesseract runs in its own worker, started from this one. Frames come
 * in as transferred ImageBitmaps; results go back as plain data plus a JPEG of
 * the rectified card for the review UI.
 */
import { expose } from 'comlink';
import { Catalog } from '../games/catalog';
import type { CollectorIndex } from '../games/collectorIndex';
import { sameBuild } from '../games/indexBuilds';
import { browserIndexSource, loadManifest, loadNameDictionary, onBuildChange } from '../games/indexClient';
import { getGame, pictureUrl } from '../games/registry';
import type { GameId, IndexManifest } from '../games/types';
import { printingCode } from '../review/explain';
import type { Quad } from '../vision/geometry';
import type { RgbaImage } from '../vision/image';
import type { QualityAdvice, QualityIssue, QualityMetrics } from '../vision/quality';
import { FINGERPRINT_VERSION } from './fingerprint';
import type { PrintingCandidate } from './identify';
import { detectCards } from '../vision/detect';
import { LIVE_DETECT_SIZE, LiveScanner, type LiveRead, type QuietSpell, type TrailFrame } from './liveScanner';
import { speedFrame, WATCH_REPEATS, type SpeedSample } from './speedTest';
import type { LivePhase, ReadTrigger } from './liveSession';
import { NameIndex } from './nameSearch';
import type { OcrEngine } from './ocr';
import { detectOptions, recognizeCards, recognizeFrame, type Decision, type Recognition } from './pipeline';
import { createTesseractEngine } from './tesseract';

declare const __OCR_DIR__: string;

export interface ScanResult {
  decision: Decision;
  /** Card names, best first, at most five. */
  names: string[];
  /** Exact printings, best first, at most five. */
  printings: PrintingCandidate[];
  /** 0–1, that names[0] is right. */
  nameConfidence: number;
  /** 0–1, that printings[0] is right: what auto-accept goes by. */
  confidence: number;
  titleText: string;
  /** The collector line as OCR read it. */
  collectorText: string;
  /** The rectified card, upright, as a JPEG. */
  card: Blob | null;
  /** Milliseconds per recognition stage. */
  timings: Record<string, number>;
  /** Milliseconds in the worker for the whole frame or photo, JPEG included. */
  elapsedMs: number;
  /** What might have made the card hard to read. */
  advice: QualityAdvice[];
  /** Live mode tried this card several times and none of the reads worked. */
  gaveUp: boolean;
  /** No outline was clear, so the card was found by looking at the middle of the photo. */
  guessedOutline: boolean;
  /** The batch is locked to some sets, and the best name has no printing in them. */
  outsideLock: boolean;
  /** The paths recognition took (see Recognition.trace). */
  trace: string[];
  /** The quality gate's measurements and verdict for the card that was read; null when none was. */
  quality: (QualityMetrics & { issues: QualityIssue[]; inFrame: boolean }) | null;
  /** The frame or photo's size, as read. */
  frame: { width: number; height: number };
  /** In a photo of several cards: this one is cut off by the photo's edge (never auto-accepted). */
  partial?: boolean;
}

export interface FrameOutcome {
  frame: { width: number; height: number };
  /** Where the card is in the frame, for the overlay. */
  corners: Quad | null;
  steadyFrames: number;
  /** Live mode's progress with the card in view (always `empty` for photos). */
  phase: LivePhase;
  /** What to fix, most important first. Empty when the frame is fine. */
  issues: QualityIssue[];
  /** Worth saying, but not a reason to skip the frame. */
  advice: QualityAdvice[];
  /** The quality gate's measurements of the card in view, for the debug readout. */
  metrics: QualityMetrics | null;
  /** Milliseconds in the worker: `detect` and `total` for every frame, plus the read when there was one. */
  timings: Record<string, number>;
  /** Present when this frame was read and it is a new card. */
  result: ScanResult | null;
  /** A photo of several cards (then `result` is null): every card read from it, and the outlines that named nothing. */
  several?: { results: ScanResult[]; unread: Blob[] };
  /**
   * This frame read the card already counted again, because it looked
   * different (glare, foil shimmer), and found it was the same card: nothing
   * is counted.
   */
  sameCard?: boolean;
  /** That read, and why it was taken for the same card, for the test log. */
  repeat?: { result: ScanResult; why: string };
  /** For a live read (counted or not): why live mode read the card, and the frames before it, for the test log. */
  liveRead?: { trigger: ReadTrigger; distance: number | null; frames: TrailFrame[] };
  /** Another frame was still being read, so this one was dropped: nothing to show. */
  busy?: true;
  /**
   * Live mode went a while without reading anything: what it saw meanwhile,
   * for the test log; with a small picture of the frame when detection found
   * an outline on fewer than half its frames (round 10: foils lost to it).
   */
  quiet?: QuietSpell & { picture?: Blob };
  /** The card read last was forgotten on this frame, for the test log. */
  gone?: { card: string | null; moved: boolean; frames: TrailFrame[] };
  /** With `repeat`: the re-read is much surer than the read the card was counted as, and should stand in for it. */
  upgrade?: true;
  /** A counted live read's number, and the earlier junk reads (by number) it stands in for (see LiveRead). */
  seq?: number;
  supersedes?: number[];
}

/** What reading one imported file gave (bulk import). */
export type FileRead =
  | {
      kind: 'cards';
      /** One per card found, each with its own crop. */
      results: ScanResult[];
      /**
       * In a photo of several cards: outlines found as cards whose read named
       * nothing (an empty binder pocket, or a card too worn or glared to read),
       * as pictures. Never filed by themselves, never dropped: listed for the user.
       */
      unread: Blob[];
      frame: { width: number; height: number };
      timings: Record<string, number>;
    }
  | {
      kind: 'no-card';
      /** The whole photo, small, in a card-shaped picture: what a review shows if the user sends it there anyway. */
      picture: Blob | null;
      frame: { width: number; height: number };
      timings: Record<string, number>;
    }
  /** The browser couldn't open the file as an image (desktop Chrome and HEIC, say, or a damaged file). */
  | { kind: 'unopenable' };

/**
 * Live frames are capped by the camera constraints; photos are scaled down to
 * this. Detection works on a small copy anyway; the full size is kept for the
 * collector line, whose text is only a few pixels tall at lower resolutions.
 */
const PHOTO_MAX_SIDE = 3000;
/** wasm-feature-detect's SIMD probe. */
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

/** The game live mode, photos and the speed test read: the Scan tab's batch's. */
let game: GameId | null = null;
let ocr: OcrEngine | null = null;
/** The batch's set lock; empty for any set. */
let lockSets: string[] = [];
/** The batch's language: which printing a scan is, for games that index one per language. */
let language: string | undefined;
let live = new LiveScanner();
/** Live mode's copy-on-top setting, kept for a new LiveScanner. */
let countCopies = false;
/** The speed test is running: camera frames are dropped meanwhile, so neither slows the other. */
let speedTesting = false;

function pixels(bitmap: ImageBitmap, maxSide: number): RgbaImage {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot read pixels in a worker');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { width, height, data: context.getImageData(0, 0, width, height).data };
}

/** Width of the frame snapshot a quiet spell carries when detection kept failing. */
const SNAPSHOT_WIDTH = 180;
/** Below this share of a quiet spell's frames with an outline, it carries a snapshot. */
const SNAPSHOT_OUTLINE_SHARE = 0.5;

/** The frame, small, as a JPEG. */
async function snapshot(image: RgbaImage): Promise<Blob> {
  const full = new OffscreenCanvas(image.width, image.height);
  full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
  const height = Math.round((image.height * SNAPSHOT_WIDTH) / image.width);
  const small = new OffscreenCanvas(SNAPSHOT_WIDTH, height);
  small.getContext('2d')!.drawImage(full, 0, 0, SNAPSHOT_WIDTH, height);
  return small.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
}

async function toJpeg(image: RgbaImage): Promise<Blob> {
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d')!;
  context.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

/** The card-shaped picture a photo with no card found gets: the whole photo, letterboxed. */
const PICTURE_SIZE = { width: 366, height: 510 };

async function wholePicture(image: RgbaImage): Promise<Blob> {
  const full = new OffscreenCanvas(image.width, image.height);
  // No copy when the pixels already sit in an ImageData-ready array: this is a 3000-pixel photo.
  const data = image.data instanceof Uint8ClampedArray && image.data.buffer instanceof ArrayBuffer ? (image.data as Uint8ClampedArray<ArrayBuffer>) : new Uint8ClampedArray(image.data);
  full.getContext('2d')!.putImageData(new ImageData(data, image.width, image.height), 0, 0);
  const scale = Math.min(PICTURE_SIZE.width / image.width, PICTURE_SIZE.height / image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const small = new OffscreenCanvas(PICTURE_SIZE.width, PICTURE_SIZE.height);
  const context = small.getContext('2d')!;
  context.fillStyle = '#18181b';
  context.fillRect(0, 0, PICTURE_SIZE.width, PICTURE_SIZE.height);
  context.drawImage(full, (PICTURE_SIZE.width - width) / 2, (PICTURE_SIZE.height - height) / 2, width, height);
  return small.convertToBlob({ type: 'image/jpeg', quality: 0.75 });
}

/** What reading a card of `gameId` (live mode's game when not given) needs, from the parts loaded now. */
function ready(gameId: GameId | null = game) {
  const index = gameId ? loaded.get(gameId) : undefined;
  if (!gameId || !index || !ocr) throw new Error('The recognizer is not loaded yet');
  const adapter = getGame(gameId);
  return {
    regions: adapter.regions,
    names: index.names,
    ocr,
    printings: { game: adapter, catalog: index.catalog, collectors: index.collectors, lockSets, language },
  };
}

async function toResult(recognition: Recognition, started: number, frame: { width: number; height: number }, gaveUp = false): Promise<ScanResult> {
  // A picture that fails to encode must not lose a card live mode has already counted (QA L-h).
  const card = recognition.card ? await toJpeg(recognition.card).catch(() => null) : null;
  return {
    decision: recognition.decision,
    names: recognition.names,
    printings: recognition.printings,
    nameConfidence: recognition.nameConfidence,
    confidence: recognition.confidence,
    titleText: recognition.title?.text ?? '',
    collectorText: recognition.collector?.text ?? '',
    card,
    timings: recognition.timings,
    elapsedMs: performance.now() - started,
    advice: recognition.quality?.advice ?? [],
    gaveUp,
    guessedOutline: recognition.guessedOutline,
    outsideLock: recognition.outsideLock,
    trace: recognition.trace,
    quality: recognition.quality
      ? { ...recognition.quality.metrics, issues: recognition.quality.issues, inFrame: !recognition.quality.issues.includes('out-of-frame') }
      : null,
    frame,
  };
}

/** The cards read from a photo of several: those that named a card, and pictures of the outlines that named nothing. */
async function severalResults(
  cards: readonly (Recognition & { partial: boolean })[],
  started: number,
  frame: { width: number; height: number },
): Promise<{ results: ScanResult[]; unread: Blob[] }> {
  const results: ScanResult[] = [];
  const unread: Blob[] = [];
  for (const card of cards) {
    if (card.names.length > 0) results.push({ ...(await toResult(card, started, frame)), ...(card.partial ? { partial: true } : {}) });
    else if (card.card) {
      const picture = await toJpeg(card.card).catch(() => null);
      if (picture) unread.push(picture);
    }
  }
  return { results, unread };
}

/** A live read as the main thread gets it: a new card (`result`), or the card already counted (`repeat`). */
async function liveOutcome(read: LiveRead, started: number, outcome: FrameOutcome): Promise<void> {
  const result = await toResult(read.recognition, started, outcome.frame, read.gaveUp);
  outcome.liveRead = { trigger: read.trigger, distance: read.distance, frames: read.frames };
  if (read.seq !== undefined) outcome.seq = read.seq;
  if (read.supersedes) outcome.supersedes = read.supersedes;
  if (read.counted) {
    outcome.result = result;
  } else {
    outcome.sameCard = true;
    outcome.repeat = { result, why: read.why ?? 'same card' };
    if (read.upgrade) outcome.upgrade = true;
  }
}

/** What recognition reads from the card index, all from one build of it. */
interface LoadedIndex {
  build: IndexManifest;
  names: NameIndex;
  catalog: Catalog;
  collectors: CollectorIndex | null;
}

/**
 * Each game's index, loaded the first time the game is needed and then kept:
 * a bulk import into one game's batch can run while the Scan tab reads
 * another's.
 */
const loaded = new Map<GameId, LoadedIndex>();
const loading = new Map<GameId, Promise<void>>();

async function loadIndex(gameId: GameId): Promise<LoadedIndex> {
  // One build for the names, the catalog and the collectors, even if another becomes active meanwhile.
  const build = await loadManifest();
  const nextCatalog = new Catalog(browserIndexSource(gameId, build), FINGERPRINT_VERSION);
  const dictionary = await loadNameDictionary(gameId, build);
  // Collector lookups are a fallback; scanning works without them.
  const nextCollectors = await nextCatalog.collectors(dictionary).catch(() => null);
  return { build, names: new NameIndex(dictionary), catalog: nextCatalog, collectors: nextCollectors };
}

function useIndex(gameId: GameId, index: LoadedIndex): void {
  loaded.set(gameId, index);
  // Every fingerprint (about 1.8 MB for Magic, cached), for cards whose title can't be read. Not
  // awaited: the first scans don't need it, and a failure only means text-only recognition.
  void index.catalog.fingerprintTable().catch(() => null);
}

let engine: Promise<OcrEngine> | null = null;

/** The OCR engine, started once and shared by every game (each reads with its own characters). */
function ocrEngine(): Promise<OcrEngine> {
  if (!engine) {
    const base = new URL(`${import.meta.env.BASE_URL}${__OCR_DIR__}/`, self.location.origin).href;
    const core = WebAssembly.validate(SIMD_PROBE) ? 'tesseract-core-simd-lstm.js' : 'tesseract-core-lstm.js';
    engine = createTesseractEngine({
      langPath: base.replace(/\/$/, ''),
      corePath: `${base}${core}`,
      workerPath: `${base}worker.min.js`,
      // The versioned directory names the model, so a model change can't reuse an old cached one.
      cachePath: __OCR_DIR__,
    });
    engine.then(
      (started) => (ocr = started),
      () => (engine = null), // Let the next attempt try again.
    );
  }
  return engine;
}

/** Loads a game's index and the OCR engine, once. */
function prepare(gameId: GameId): Promise<void> {
  let pending = loading.get(gameId);
  if (!pending) {
    pending = Promise.all([loadIndex(gameId), ocrEngine()]).then(([index, started]) => {
      ocr = started;
      useIndex(gameId, index);
      // A switch while this was loading.
      followIndexBuild();
    });
    pending.catch(() => loading.delete(gameId));
    loading.set(gameId, pending);
  }
  return pending;
}

/**
 * Moves to the active build of the card index when it isn't the one in use.
 * The parts are swapped together; a read already under way finishes on the
 * build it started with (ready() hands it the parts).
 */
let switching: Promise<void> = Promise.resolve();
function followIndexBuild(): void {
  switching = switching
    .then(async () => {
      const active = await loadManifest();
      for (const [gameId, index] of [...loaded]) {
        if (sameBuild(active, index.build)) continue;
        // Keep the build in use for a game that fails; the next switch tries again.
        await loadIndex(gameId).then((next) => useIndex(gameId, next), () => {});
      }
    })
    .catch(() => {});
}
onBuildChange(followIndexBuild);

const api = {
  /**
   * Makes `gameId` the game live mode, photos and the speed test read,
   * loading it first. Live mode starts afresh on another game: the card read
   * last was the other game's.
   */
  async load(gameId: GameId): Promise<void> {
    await prepare(gameId);
    if (game === gameId) return;
    if (game !== null) {
      live = new LiveScanner();
      live.setCountCopies(countCopies);
    }
    game = gameId;
  },

  /** Loads a game for a bulk import or the speed test, without changing live mode's game. */
  prepare(gameId: GameId): Promise<void> {
    return prepare(gameId);
  },

  /**
   * One live camera frame. Reads the card once it has been steady for a few
   * frames. A frame that comes while another is still being read is dropped
   * (`busy`): reads never overlap.
   */
  async live(bitmap: ImageBitmap): Promise<FrameOutcome> {
    if (live.busy || speedTesting) {
      const frame = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return { frame, corners: null, steadyFrames: 0, phase: 'empty', issues: [], advice: [], metrics: null, timings: {}, result: null, busy: true };
    }
    const started = performance.now();
    const context = ready();
    const frame = pixels(bitmap, Number.POSITIVE_INFINITY);
    const copied = performance.now();
    const seen = await live.frame(frame, context);
    const { read, busy: _busy, ...rest } = seen;
    const outcome: FrameOutcome = { ...rest, timings: { pixels: copied - started, ...seen.timings }, result: null };
    if (read) await liveOutcome(read, started, outcome);
    const quiet = outcome.quiet;
    if (quiet && quiet.frames.filter((entry) => entry.outline).length < quiet.frames.length * SNAPSHOT_OUTLINE_SHARE) {
      outcome.quiet = { ...quiet, picture: await snapshot(frame).catch(() => undefined) };
    }
    outcome.timings.total = performance.now() - started;
    return outcome;
  },

  /** The flashlight was switched: hold the card read last while the camera re-exposes, then check it. */
  cameraChanged(): void {
    live.cameraChanged();
  },

  /** Read the card in view again, even though it hasn't left. */
  again(): void {
    live.again();
  },

  /** The batch's set lock, for every read from now on. Empty for any set. */
  /** Count an identical copy put on top (a Scan setting, off by default). */
  setCountCopies(on: boolean): void {
    countCopies = on;
    live.setCountCopies(on);
  },

  setLock(sets: string[]): void {
    lockSets = [...sets];
  },

  /** The batch's language, for every read from now on (games with a printing per language use it). */
  setLanguage(lang: string): void {
    language = lang || undefined;
  },

  /**
   * A still photo: always read, since it can't be retaken the way a live
   * frame can. A photo of several cards (a binder page, a spread) gives every
   * card in it; a photo of one is read as it always was.
   */
  async photo(bitmap: ImageBitmap): Promise<FrameOutcome> {
    const started = performance.now();
    const context = ready();
    const frame = pixels(bitmap, PHOTO_MAX_SIDE);
    const copied = performance.now() - started;
    const size = { width: frame.width, height: frame.height };
    const read = await recognizeCards(frame, { ...context, readDespiteQuality: true, keepImages: true, centerFallback: true });
    if (read.multi) {
      const several = await severalResults(read.cards, started, size);
      return {
        frame: size,
        corners: null,
        steadyFrames: 0,
        phase: 'empty',
        issues: [],
        advice: [],
        metrics: null,
        timings: { pixels: copied, ...read.timings, total: performance.now() - started },
        result: null,
        several,
      };
    }
    const recognition = read.cards[0] ?? null;
    return {
      frame: size,
      corners: recognition?.detection?.corners ?? null,
      steadyFrames: 0,
      phase: 'empty',
      issues: recognition?.quality?.issues ?? [],
      advice: recognition?.quality?.advice ?? [],
      metrics: recognition?.quality?.metrics ?? null,
      timings: { pixels: copied, ...read.timings, total: performance.now() - started },
      result: recognition && recognition.decision !== 'no-card' ? await toResult(recognition, started, size) : null,
    };
  },

  /**
   * One file from a bulk import. The file is opened here, not on the main
   * thread, scaled down like a photo and let go straight away, so a long
   * import never holds more than one picture. The batch's game and set lock
   * come with each file: the import outlives the Scan tab that sends the live
   * lock, and the Scan tab may move on to another game's batch meanwhile.
   */
  async importFile(file: Blob, options: { game: GameId; lockSets: string[]; language?: string }): Promise<FileRead> {
    await prepare(options.game);
    const started = performance.now();
    const context = ready(options.game);
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      return { kind: 'unopenable' };
    }
    const decoded = performance.now();
    const frame = pixels(bitmap, PHOTO_MAX_SIDE);
    const copied = performance.now();
    const read = await recognizeCards(frame, {
      ...context,
      printings: { ...context.printings, lockSets: [...options.lockSets], language: options.language },
      readDespiteQuality: true,
      keepImages: true,
      centerFallback: true,
    });
    const size = { width: frame.width, height: frame.height };
    const timings = { decode: decoded - started, pixels: copied - decoded, ...read.timings };
    if (read.cards.length === 0) {
      const picture = await wholePicture(frame).catch(() => null);
      return { kind: 'no-card', picture, frame: size, timings: { ...timings, total: performance.now() - started } };
    }
    const { results, unread } = read.multi ? await severalResults(read.cards, started, size) : { results: [await toResult(read.cards[0]!, started, size)], unread: [] };
    return { kind: 'cards', results, unread, frame: size, timings: { ...timings, total: performance.now() - started } };
  },

  /**
   * The speed test (speedTest.ts): each of the game's speed cards, its
   * picture from the game's data source, laid in a frame, watched and read as
   * live mode would. Nothing is counted; live mode's frames are dropped until
   * it ends. `onCard` hears after each card.
   */
  async speedTest(gameId: GameId, onCard?: (done: number, total: number) => void): Promise<SpeedSample[]> {
    if (speedTesting) throw new Error('A speed test is already running');
    await prepare(gameId);
    const base = ready(gameId);
    // The speed cards are English printings, read as a batch with no lock would read them.
    const context = { ...base, printings: { ...base.printings, lockSets: [], language: undefined } };
    const regions = context.regions;
    const cards = getGame(gameId).speedCards ?? [];
    speedTesting = true;
    const samples: SpeedSample[] = [];
    try {
      for (const [index, card] of cards.entries()) {
        const label = `${card.name} (${card.set.toUpperCase()} ${card.number})`;
        const empty: SpeedSample = {
          card: label,
          loaded: false,
          watchMs: [],
          readMs: 0,
          stages: {},
          read: { name: null, printing: null, decision: 'no-card', confidence: 0 },
          rightName: false,
          rightPrinting: false,
        };
        let picture: ImageBitmap | null = null;
        let expectedId: string | null = null;
        try {
          const printings = await context.printings.catalog.printings(card.name);
          const printing = printings.find((entry) => entry.printing.set === card.set && entry.printing.number === card.number)?.printing;
          if (printing?.image) {
            expectedId = printing.id;
            const response = await fetch(pictureUrl(printing.image));
            if (response.ok) picture = await createImageBitmap(await response.blob());
          }
        } catch {
          picture = null;
        }
        if (!picture || !expectedId) {
          samples.push(empty);
          onCard?.(index + 1, cards.length);
          continue;
        }
        const canvas = speedFrame(picture, index);
        picture.close();
        const watchMs: number[] = [];
        for (let repeat = 0; repeat < WATCH_REPEATS; repeat++) {
          const started = performance.now();
          const frame = pixels(await createImageBitmap(canvas), Number.POSITIVE_INFINITY);
          detectCards(frame, detectOptions(regions, LIVE_DETECT_SIZE));
          watchMs.push(performance.now() - started);
        }
        const started = performance.now();
        const frame = pixels(await createImageBitmap(canvas), Number.POSITIVE_INFINITY);
        const recognition = await recognizeFrame(frame, { ...context, keepImages: true });
        if (recognition.card) await toJpeg(recognition.card).catch(() => null);
        const readMs = performance.now() - started;
        const best = recognition.printings[0]?.printing ?? null;
        samples.push({
          card: label,
          loaded: true,
          watchMs,
          readMs,
          stages: recognition.timings,
          read: {
            name: recognition.names[0] ?? null,
            printing: best ? printingCode(best) : null,
            decision: recognition.decision,
            confidence: recognition.confidence,
          },
          rightName: recognition.names[0] === card.name,
          rightPrinting: best?.id === expectedId,
        });
        onCard?.(index + 1, cards.length);
      }
    } finally {
      speedTesting = false;
    }
    return samples;
  },
};

export type RecognizeWorker = typeof api;

expose(api);
