/**
 * The speed test (Scan → gear → Debugging → Speed test): how fast this device
 * recognizes cards, so a mid-range phone can be measured without a stack of
 * cards, a stand or a stopwatch.
 *
 * The game's speed cards (GameAdapter.speedCards, a dozen printings) are fetched from Scryfall's image CDN (the review
 * UI loads card pictures from there too), each laid on a plain table in a
 * 720×1280 portrait frame, as live mode's default camera gives it, and run
 * through what live mode does with a frame: watching it (detection at
 * LIVE_DETECT_SIZE, on every frame) and reading it (recognizeFrame, then the
 * JPEG of the card, once a card is steady). Nothing is counted or added.
 *
 * `npm run speed` runs the same test in Chromium with the CPU slowed 4× and
 * 6×, roughly a mid-range and a low-end phone (scripts/speed.ts).
 */

/** Live mode's default camera frame, portrait. */
export const SPEED_FRAME = { width: 720, height: 1280 } as const;

/** Frames watched per card, for a steadier number than one. */
export const WATCH_REPEATS = 5;

/** Live mode reads a card once it has been steady this many frames (liveSession's LIVE_STABILITY), plus the frame it is read on. */
const FRAMES_BEFORE_READ = 3;

export interface SpeedSample {
  card: string;
  /** False when the picture couldn't be fetched: nothing was timed. */
  loaded: boolean;
  /** Milliseconds per watched frame (pixels copied from the frame, then detection), one per repeat. */
  watchMs: number[];
  /** Milliseconds for the whole read, JPEG of the card included. */
  readMs: number;
  /** Milliseconds per recognition stage of the read. */
  stages: Record<string, number>;
  /** What the read said. */
  read: { name: string | null; printing: string | null; decision: string; confidence: number };
  /** The read named the right card, and the right printing. */
  rightName: boolean;
  rightPrinting: boolean;
}

export interface Percentiles {
  p50: number;
  p95: number;
  n: number;
}

export interface SpeedSummary {
  /** Cards timed (pictures that loaded). */
  cards: number;
  watch: Percentiles;
  read: Percentiles;
  /** Per recognition stage, over the reads that reached it. */
  stages: Record<string, Percentiles>;
  /** Frames a second live mode can watch while no card is being read. */
  watchFps: number;
  /**
   * Cards a minute recognition alone allows at the median: the frames a card
   * is watched before it is read, plus the read. Hands are slower than this.
   */
  cardsPerMinute: number;
  rightNames: number;
  rightPrintings: number;
  added: number;
}

export function percentiles(values: readonly number[]): Percentiles {
  if (values.length === 0) return { p50: 0, p95: 0, n: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))]!;
  return { p50: at(0.5), p95: at(0.95), n: sorted.length };
}

export function summarizeSpeed(samples: readonly SpeedSample[]): SpeedSummary {
  const timed = samples.filter((sample) => sample.loaded);
  const watch = percentiles(timed.flatMap((sample) => sample.watchMs));
  const read = percentiles(timed.map((sample) => sample.readMs));
  const stageValues: Record<string, number[]> = {};
  for (const sample of timed) {
    for (const [stage, ms] of Object.entries(sample.stages)) (stageValues[stage] ??= []).push(ms);
  }
  const stages = Object.fromEntries(Object.entries(stageValues).map(([stage, values]) => [stage, percentiles(values)]));
  const perCard = FRAMES_BEFORE_READ * watch.p50 + read.p50;
  return {
    cards: timed.length,
    watch,
    read,
    stages,
    watchFps: watch.p50 > 0 ? 1000 / watch.p50 : 0,
    cardsPerMinute: perCard > 0 ? 60_000 / perCard : 0,
    rightNames: timed.filter((sample) => sample.rightName).length,
    rightPrintings: timed.filter((sample) => sample.rightPrinting).length,
    added: timed.filter((sample) => sample.read.decision === 'accept').length,
  };
}

/** The summary as a few lines of text, to copy into a message. */
export function speedText(summary: SpeedSummary, device: string): string {
  const ms = (value: number) => `${Math.round(value)}`;
  const stageLine = Object.entries(summary.stages)
    .sort(([, a], [, b]) => b.p50 - a.p50)
    .map(([stage, p]) => `${stage} ${ms(p.p50)}/${ms(p.p95)}`)
    .join(', ');
  return [
    `Manifest speed test · ${device}`,
    `Watching a frame: ${ms(summary.watch.p50)} ms (p95 ${ms(summary.watch.p95)}), about ${summary.watchFps.toFixed(1)} frames/s`,
    `Reading a card: ${ms(summary.read.p50)} ms (p95 ${ms(summary.read.p95)})`,
    `Recognition allows about ${Math.round(summary.cardsPerMinute)} cards/min (goal: 60, under 500 ms a read)`,
    `Right: ${summary.rightNames}/${summary.cards} names, ${summary.rightPrintings}/${summary.cards} printings, ${summary.added} added`,
    `Stages p50/p95 ms: ${stageLine}`,
  ].join('\n');
}

/** A small, repeatable pseudo-random sequence, so every device gets the same frames. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Card i's frame: a wooden-brown table with a little noise, the card at about
 * 62% of the frame's width, turned a few degrees, a little off centre.
 * Worker or page, wherever OffscreenCanvas is.
 */
export function speedFrame(card: ImageBitmap, index: number): OffscreenCanvas {
  const { width, height } = SPEED_FRAME;
  const random = seeded(index + 1);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#6b4a2f');
  gradient.addColorStop(1, '#4a3220');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  for (let i = 0; i < 1500; i++) {
    context.fillStyle = `rgba(${random() < 0.5 ? '0,0,0' : '255,255,255'},${0.04 + random() * 0.06})`;
    context.fillRect(random() * width, random() * height, 1 + random() * 3, 1 + random() * 3);
  }
  const cardWidth = width * (0.58 + random() * 0.08);
  const cardHeight = (cardWidth * 88) / 63;
  context.save();
  context.translate(width / 2 + (random() - 0.5) * 40, height / 2 + (random() - 0.5) * 60);
  context.rotate(((random() - 0.5) * 8 * Math.PI) / 180);
  context.shadowColor = 'rgba(0,0,0,0.45)';
  context.shadowBlur = 18;
  context.drawImage(card, -cardWidth / 2, -cardHeight / 2, cardWidth, cardHeight);
  context.restore();
  return canvas;
}
