/**
 * The test log: one entry per live or photo read, and the user's follow-ups
 * (a review resolved, an Undo, a printing changed), so a phone test can be
 * sent as one file instead of screenshots, and its corrections become real
 * scan fixtures (tests/eval/testlog-fixtures.ts). Off unless the user turns it
 * on; it stays in this browser's IndexedDB until they share it. Format:
 * tests/eval/TESTLOG.md.
 */
import type { SpeedSample, SpeedSummary } from '../recognize/speedTest';
import { db } from './db';

export const TESTLOG_FORMAT = 'manifest-testlog';
export const TESTLOG_VERSION = 1;
/** Reads kept: older ones, and their follow-ups, are dropped as new ones come in. */
export const TESTLOG_MAX_READS = 300;

export interface TestLogPrinting {
  id: string;
  name: string;
  set: string;
  number: string;
}

export interface TestLogCandidate extends TestLogPrinting {
  score: number;
  /** Title similarity, 0–1. */
  title: number;
  /** Art + card fingerprint distance, of 128 bits; null without one. */
  art: number | null;
  /** How the collector line fitted: score, and number and set verdicts. */
  collector: { number: string; set: string; score: number } | null;
  sources: string[];
}

export type TestLogOutcome =
  | { kind: 'added'; printingId: string; finish: string }
  | { kind: 'review'; reason: string }
  /** The card already counted, read again because it looked different: nothing counted. */
  | { kind: 'same-card'; why: string };

export interface TestLogSettings {
  camera: 720 | 1080;
  flashlight: boolean;
  lockSets: string[];
  foil: boolean;
  lang: string;
  condition: string;
  sound: string;
}

export interface TestLogRead {
  /** The read's id, which follow-up events refer to. */
  id: string;
  kind: 'read';
  /** ISO timestamp. */
  at: string;
  source: 'live' | 'photo' | 'file';
  build: string;
  userAgent: string;
  settings: TestLogSettings;
  /** The camera frame's or photo's size. */
  frame: { width: number; height: number } | null;
  /** Milliseconds per stage, as the timings readout shows them. */
  timings: Record<string, number>;
  quality: {
    brightness: number;
    noise: number;
    sharpness: number;
    tilt: number;
    /** A light's reflection, as a share of the card (0 when none). */
    glare: number;
    cardWidth: number;
    inFrame: boolean;
    issues: string[];
    advice: string[];
  } | null;
  ocr: { title: string; collector: string };
  /** Which paths recognition took: renderings, fallbacks, searches skipped (see pipeline.ts). */
  trace: string[];
  candidates: TestLogCandidate[];
  nameConfidence: number;
  confidence: number;
  outcome: TestLogOutcome;
  /** Live reads: why live mode read the card, and what it saw in the frames before. */
  live?: TestLogLive;
  /** The upright card as a small JPEG, when pictures are included. */
  crop?: ArrayBuffer;
}

/** How live mode came to read a card (see liveSession.ts), for telling a double count's cause. */
export interface TestLogLive {
  /**
   * `fresh`: the first card, or the first after the card read last was gone;
   * `different`: it looked unlike the card read last; `camera`: a check after
   * the flashlight changed; `again`: Read again.
   */
  trigger: string;
  /** For `different` and `camera`: fingerprint distance (of 128 bits) from the card read last. */
  distance: number | null;
  /** The frames since the read before, oldest first (at most 24). */
  frames: TestLogFrame[];
}

export interface TestLogFrame {
  /** Milliseconds since the frame before. */
  ms: number;
  /** Detection found an outline. */
  outline: boolean;
  /** How far it was from where the card read last lay, as a share of its diagonal. */
  moved: number | null;
  /** Fingerprint distance from the card read last to what lay where it was, when that was looked at. */
  probe: number | null;
  /** The same for an outline found far from where it lay, when one was (builds after round 10). */
  away?: number | null;
  /** Frames in a row, so far, that showed the card read last gone. */
  gone: number;
  /** The camera was settling after the flashlight changed. */
  hold: boolean;
  /** Live mode's phase (`empty`, `settling`, `reading`, `read`). Logs before round 9 have none of the fields below. */
  phase?: string;
  /** Steady frames so far: a card is read, or checked for a new card on top, once it has been steady for a couple. */
  steady?: number;
  /**
   * The check for a new card on top: fingerprint distance (of 128 bits) from
   * the steady card in view to the closest look of the card read last. Over 24
   * on two checks in a row reads it. Null when not checked.
   */
  far?: number | null;
  /** The frame's mean brightness, 0–255. */
  light?: number;
  /** What the quality gate found wrong with the card in view (it isn't read while there is any). */
  issues?: string[];
}

export type TestLogEventType =
  /** A review resolved as a printing: the ground truth. `via` says how it was found. */
  | 'review-accepted'
  | 'review-discarded'
  /** A thumbnail's Undo: the card was taken back out. */
  | 'undo'
  /** A batch row's printing changed: the ground truth for every read that went into it. */
  | 'printing-changed'
  /** The flashlight was switched on or off (`on`); about no read. */
  | 'flashlight'
  /** "+1": one more copy of the card just added (an identical copy put straight on top isn't counted by itself). */
  | 'copy-added'
  /**
   * Live mode went 2 seconds without reading anything: `frames` says what it
   * saw meanwhile (a card not found, never steady, failing the quality gate,
   * or too like the card read last), `ms` how long since the last read. About no read.
   * After 5 in a row, one every 30 s with a `summary` of all its frames.
   */
  | 'quiet'
  /**
   * The card read last was forgotten (taken for gone): `card` names it,
   * `moved` says whether outlines kept being found (it seemed moved, not taken
   * away), `frames` are the frames that led to it. About no read.
   */
  | 'gone'
  /**
   * A live re-read of the card already counted, much surer than the read it
   * was counted as, stood in for that read: `readIds` are [the read replaced,
   * the new read]. The replaced read's review was removed.
   */
  | 'replaced'
  /**
   * Quick confirm: a "looks right" guess (`printing`) the user marked wrong
   * when adding the rest: a labelled negative for the cutoff (`cutoff`).
   */
  | 'bulk-rejected'
  /** Quick confirm: a group added with "Add N cards" taken back with its Undo; `readIds` are all of them. */
  | 'bulk-undone'
  /** The speed test was run (recognize/speedTest.ts): `speed` has its summary and each card's timings. About no read. */
  | 'speed-test';

export interface TestLogEvent {
  id: string;
  kind: 'event';
  at: string;
  type: TestLogEventType;
  /** The reads this is about. */
  readIds: string[];
  printing?: TestLogPrinting;
  /** For a printing change, what it was before. */
  from?: TestLogPrinting;
  finish?: string;
  qty?: number;
  /** For an accepted review: `candidate-N` (its rank), `printings` (all printings of a name), `search` or `bulk` (quick confirm). */
  via?: string;
  /** For quick confirm (`via: 'bulk'`, `bulk-rejected`): the name confidence from which reviews looked right. */
  cutoff?: number;
  /** For `flashlight`: switched on, or off. */
  on?: boolean;
  /** For `quiet`: milliseconds since the last read, and the frames since it (or the quiet spell before), oldest first. For `gone`: the frames that led to it. */
  ms?: number;
  frames?: TestLogFrame[];
  /** For a long `quiet` stretch: what all its frames showed, in sum. */
  summary?: {
    frames: number;
    outline: number;
    steadyMax: number;
    phases: Record<string, number>;
    light: [number, number];
    issues: Record<string, number>;
  };
  /** For `gone`: the card forgotten, and whether it seemed only moved. */
  card?: string | null;
  moved?: boolean;
  /** For `quiet`, when detection found an outline on fewer than half its frames and pictures are included: the frame, small, as a JPEG. */
  picture?: ArrayBuffer;
  /** For `speed-test`: the device, the summary as text, and the numbers. */
  speed?: { device: string; text: string; summary: SpeedSummary; samples: SpeedSample[] };
}

export type TestLogEntry = TestLogRead | TestLogEvent;

/** A printing as the log names it. */
export function logPrinting(printing: { id: string; name: string; set: string; number: string }): TestLogPrinting {
  return { id: printing.id, name: printing.name, set: printing.set, number: printing.number };
}

/** The scan ids that are known, for an event's `readIds`. */
export const knownIds = (...ids: (string | undefined)[]): string[] => ids.filter((id): id is string => Boolean(id));

const ENABLED_KEY = 'manifest-testlog';
const PICTURES_KEY = 'manifest-testlog-pictures';

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the switch lasts until the page closes.
  }
}

// Read on first use, not on import: the fixtures script imports this module in Node.
let enabled: boolean | null = null;
let pictures: boolean | null = null;

export function testLogEnabled(): boolean {
  enabled ??= stored(ENABLED_KEY) === '1';
  return enabled;
}

export function setTestLogEnabled(on: boolean): void {
  enabled = on;
  store(ENABLED_KEY, on ? '1' : null);
}

export function testLogPictures(): boolean {
  pictures ??= stored(PICTURES_KEY) !== '0';
  return pictures;
}

export function setTestLogPictures(on: boolean): void {
  pictures = on;
  store(PICTURES_KEY, on ? null : '0');
}

/** Adds a read and drops the oldest beyond `max`, with every follow-up older than the oldest read kept. */
export async function addTestLogRead(read: TestLogRead, max = TESTLOG_MAX_READS): Promise<void> {
  await db.transaction('rw', db.testlog, async () => {
    await db.testlog.put(read);
    const reads = await db.testlog.where('kind').equals('read').sortBy('at');
    if (reads.length <= max) return;
    const oldestKept = reads[reads.length - max]!.at;
    await db.testlog.where('at').below(oldestKept).delete();
  });
}

/**
 * Quiet spells kept: an idle camera with the log on adds one every 30 s (with
 * a frame picture when nothing is in view), and events were only pruned when
 * a read came (QA L-c). The oldest beyond this go.
 */
export const TESTLOG_MAX_QUIET = 200;

export async function addTestLogEvent(event: Omit<TestLogEvent, 'id' | 'kind' | 'at'>, maxQuiet = TESTLOG_MAX_QUIET): Promise<void> {
  await db.testlog.put({ ...event, id: crypto.randomUUID(), kind: 'event', at: new Date().toISOString() });
  if (event.type !== 'quiet') return;
  const quiet = (await db.testlog.where('kind').equals('event').sortBy('at')).filter((entry) => entry.kind === 'event' && entry.type === 'quiet');
  if (quiet.length > maxQuiet) await db.testlog.bulkDelete(quiet.slice(0, quiet.length - maxQuiet).map((entry) => entry.id));
}

/** A follow-up, recorded only while the log is on, and never in the way if storage fails. */
export function logEvent(event: Omit<TestLogEvent, 'id' | 'kind' | 'at'>): void {
  if (!testLogEnabled() || event.readIds.length === 0) return;
  void addTestLogEvent(event).catch(() => {});
}

/** The flashlight switched, recorded only while the log is on. */
export function logFlashlight(on: boolean): void {
  if (!testLogEnabled()) return;
  void addTestLogEvent({ type: 'flashlight', readIds: [], on }).catch(() => {});
}

/** A quiet spell in live mode, recorded only while the log is on; its frame snapshot only while pictures are included. */
export function logQuiet(ms: number, frames: TestLogFrame[], summary?: TestLogEvent['summary'], snapshot?: Blob): void {
  if (!testLogEnabled()) return;
  void (async () => {
    const picture = snapshot && testLogPictures() ? await snapshot.arrayBuffer() : undefined;
    await addTestLogEvent({ type: 'quiet', readIds: [], ms, frames, ...(summary ? { summary } : {}), ...(picture ? { picture } : {}) });
  })().catch(() => {});
}

/** Live mode forgot the card read last, recorded only while the log is on. */
export function logGone(card: string | null, moved: boolean, frames: TestLogFrame[]): void {
  if (!testLogEnabled()) return;
  void addTestLogEvent({ type: 'gone', readIds: [], card, moved, frames }).catch(() => {});
}

export async function testLogCount(): Promise<number> {
  return db.testlog.where('kind').equals('read').count();
}

export async function clearTestLog(): Promise<void> {
  await db.testlog.clear();
}

/** A read as it goes into the file: its picture, if any, as base64. */
export type TestLogFileRead = Omit<TestLogRead, 'crop'> & { crop?: string };
/** An event as it goes into the file: a quiet spell's frame snapshot, if any, as base64. */
export type TestLogFileEvent = Omit<TestLogEvent, 'picture'> & { picture?: string };

export interface TestLogFile {
  format: typeof TESTLOG_FORMAT;
  version: typeof TESTLOG_VERSION;
  /** ISO timestamp. */
  exportedAt: string;
  app: { build: string; userAgent: string };
  /** Oldest first. */
  reads: TestLogFileRead[];
  /** Oldest first. */
  events: TestLogFileEvent[];
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function createTestLogFile(app: TestLogFile['app'], now: Date = new Date()): Promise<TestLogFile> {
  const entries = await db.testlog.orderBy('at').toArray();
  return {
    format: TESTLOG_FORMAT,
    version: TESTLOG_VERSION,
    exportedAt: now.toISOString(),
    app,
    reads: entries
      .filter((entry): entry is TestLogRead => entry.kind === 'read')
      .map(({ crop, ...read }) => ({ ...read, ...(crop ? { crop: toBase64(crop) } : {}) })),
    events: entries
      .filter((entry): entry is TestLogEvent => entry.kind === 'event')
      .map(({ picture, ...event }) => ({ ...event, ...(picture ? { picture: toBase64(picture) } : {}) })),
  };
}

/** The file's name. The app calls it the debug log; the format inside keeps its name (TESTLOG_FORMAT). */
export function testLogFileName(now: Date = new Date()): string {
  const stamp = now.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  return `manifest-debuglog-${stamp}.json`;
}

/** Reads a test log file; throws when it isn't one this version understands. */
export function parseTestLog(text: string): TestLogFile {
  const data = JSON.parse(text) as Partial<TestLogFile>;
  if (data.format !== TESTLOG_FORMAT) throw new Error("This file isn't a Manifest test log.");
  if (data.version !== TESTLOG_VERSION) throw new Error(`This test log is version ${String(data.version)}; this reads version ${TESTLOG_VERSION}.`);
  if (!Array.isArray(data.reads) || !Array.isArray(data.events)) throw new Error('This test log is damaged: it has no reads or events.');
  return data as TestLogFile;
}

/** The build this app is: package version and commit, set at build time. */
declare const __BUILD__: string | undefined;
export const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
