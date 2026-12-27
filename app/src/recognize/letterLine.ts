/**
 * Finds a short line of small print on a shaded, patterned strip between two
 * rules, as Yu-Gi-Oh!'s set code is printed: under the shadow of the picture's
 * frame, on a mottled colour, with the text box's gold edge just below. One
 * threshold for the strip turns the shadow to ink and joins it to the letters
 * (14 of 94 real scans read), and the edge has more ink than the line, so the
 * line is found by its letters instead: thin strokes darker (or lighter) than
 * what surrounds them, in blobs of a letter's size, side by side.
 */
import type { GrayImage } from '../vision/image';
import { otsuThreshold } from '../vision/filters';
import { createGray } from '../vision/image';

export interface LetterLine {
  /** Black letters on white; everything else in the strip is white. */
  image: GrayImage;
  /** The same line in grey, darkest at its strokes, for a second reading. */
  grey: GrayImage;
  /** The strip's rows `image` covers. */
  top: number;
  /** How many letter-sized blobs the line has. */
  letters: number;
}

interface Blob {
  id: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  count: number;
}

/** Strokes are at most this share of a capital's height thick. */
const STROKE = 0.24;
/** The heights a letter's blob may have, as a share of a capital's. */
const LETTER_HEIGHT = [0.6, 1.35] as const;
/** The widest blob of letters run together. */
const LETTER_WIDTH = 3;
/** Blobs this wide or wider are rules: the frame's edges. */
const RULE_WIDTH = 3.5;
/** The widest gap inside a line: the hyphen, when it didn't come out. */
const LETTER_GAP = 0.9;
/** The longest line, "LDK2-ENY26", in capitals' heights: how far letters that didn't come out may lie. */
const LINE_WIDTH = 12;
/** Fainter than this against its surroundings (of 255) is the paper's own pattern. */
const MIN_CONTRAST = 7;

/**
 * The largest (or smallest) value within `radius` along rows, then columns.
 * Windows are built by doubling: the best of 2, 4, 8 pixels, then two of those
 * that overlap, so a wider window costs hardly more.
 */
function spread(gray: GrayImage, radius: number, largest: boolean): GrayImage {
  const { width, height } = gray;
  const window = 2 * radius + 1;
  let data = gray.data;
  for (const [step, length, count, stride] of [
    [1, width, height, width],
    [width, height, width, 1],
  ] as const) {
    const run = (from: ArrayLike<number>, shift: number) => {
      const out = new Float32Array(from.length);
      for (let line = 0; line < count; line++) {
        const start = line * stride;
        for (let k = 0; k < length; k++) {
          const a = from[start + k * step]!;
          const b = from[start + Math.min(length - 1, k + shift) * step]!;
          out[start + k * step] = largest === a > b ? a : b;
        }
      }
      return out;
    };
    let size = 1;
    while (size * 2 <= window) {
      data = run(data, size);
      size *= 2;
    }
    if (size < window) data = run(data, window - size);
    // Each value now covers the pixels after it: centre the window on its pixel.
    const centred = new Float32Array(data.length);
    for (let line = 0; line < count; line++) {
      const start = line * stride;
      for (let k = 0; k < length; k++) centred[start + k * step] = data[start + Math.max(0, k - radius) * step]!;
    }
    data = centred;
  }
  return { width, height, data };
}

/** How much darker each pixel is than the paper around strokes this thin. */
function strokes(gray: GrayImage, radius: number): GrayImage {
  const paper = spread(spread(gray, radius, true), radius, false);
  const out = createGray(gray.width, gray.height);
  for (let i = 0; i < out.data.length; i++) out.data[i] = paper.data[i]! - gray.data[i]!;
  return out;
}

function blobsOf(ink: Uint8Array, width: number, height: number): { label: Int32Array; blobs: Blob[] } {
  const label = new Int32Array(width * height).fill(-1);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || label[start] !== -1) continue;
    const blob: Blob = { id: blobs.length, x0: width, x1: -1, y0: height, y1: -1, count: 0 };
    label[start] = blob.id;
    stack.push(start);
    while (stack.length > 0) {
      const i = stack.pop()!;
      const x = i % width;
      const y = (i - x) / width;
      blob.count++;
      blob.x0 = Math.min(blob.x0, x);
      blob.x1 = Math.max(blob.x1, x);
      blob.y0 = Math.min(blob.y0, y);
      blob.y1 = Math.max(blob.y1, y);
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]) {
        if (j >= 0 && ink[j] && label[j] === -1) {
          label[j] = blob.id;
          stack.push(j);
        }
      }
    }
    blobs.push(blob);
  }
  return { label, blobs };
}

/** The line of letters in a strip whose text is darker than its paper. */
function darkLine(gray: GrayImage, capital: number): LetterLine | null {
  const { width, height } = gray;
  const depth = strokes(gray, Math.max(1, Math.round((capital * STROKE) / 2)));
  const ink = new Uint8Array(width * height);
  const ruled = new Uint8Array(width * height);
  let found: ReturnType<typeof blobsOf> | null = null;
  // The rules are the strongest strokes: once they are set aside, the letters set the threshold.
  for (let pass = 0; pass < 3; pass++) {
    const threshold = Math.max(MIN_CONTRAST, otsuThreshold(depth.data.filter((_, i) => !ruled[i])));
    for (let i = 0; i < ink.length; i++) ink[i] = !ruled[i] && depth.data[i]! >= threshold ? 1 : 0;
    found = blobsOf(ink, width, height);
    const rules = found.blobs.filter((blob) => blob.x1 - blob.x0 + 1 >= capital * RULE_WIDTH);
    if (rules.length === 0) break;
    const ids = new Set(rules.map(({ id }) => id));
    for (let i = 0; i < ink.length; i++) if (ids.has(found.label[i]!)) ruled[i] = 1;
  }
  const { label, blobs } = found!;
  const tall = (blob: Blob) => (blob.y1 - blob.y0 + 1) / capital;
  const wide = (blob: Blob) => (blob.x1 - blob.x0 + 1) / capital;
  const letters = blobs
    .filter((blob) => tall(blob) >= LETTER_HEIGHT[0] && tall(blob) <= LETTER_HEIGHT[1] && wide(blob) <= LETTER_WIDTH && wide(blob) >= 0.06)
    .sort((a, b) => a.x0 - b.x0);

  // Letters side by side at one height: the longest such run is the line.
  let line: Blob[] = [];
  for (const first of letters) {
    const run = [first];
    for (const next of letters) {
      const last = run.at(-1)!;
      if (next.x0 <= last.x0) continue;
      const level = Math.abs(next.y1 - last.y1) <= capital * 0.22 && Math.abs(next.y1 - first.y1) <= capital * 0.35;
      if (level && next.x0 - last.x1 <= capital * LETTER_GAP) run.push(next);
    }
    // A line that runs on is the text box's, not a code.
    if (run.length > line.length && run.at(-1)!.x1 - first.x0 <= capital * (LINE_WIDTH + 1)) line = run;
  }
  if (line.length < 3) return null;

  const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const y0 = median(line.map((blob) => blob.y0));
  const y1 = median(line.map((blob) => blob.y1));
  const x0 = line[0]!.x0 - capital * 0.8;
  const x1 = Math.max(...line.map((blob) => blob.x1)) + capital * 0.8;
  const slack = capital * 0.15;
  const kept = new Set(line.map(({ id }) => id));
  // What lies between the letters is theirs: the hyphen, and pieces of a letter that broke up.
  for (const blob of blobs) {
    const inside = blob.y0 >= y0 - slack && blob.y1 <= y1 + slack && blob.x0 >= x0 && blob.x1 <= x1;
    if (inside && (blob.count >= capital * capital * 0.025 || wide(blob) >= 0.2)) kept.add(blob.id);
  }
  const top = Math.max(0, Math.round(y0 - slack * 1.5));
  const bottom = Math.min(height, Math.round(y1 + slack * 1.5) + 1);
  const image = createGray(width, bottom - top);
  for (let i = 0; i < image.data.length; i++) image.data[i] = kept.has(label[top * width + i]!) ? 0 : 255;
  // In grey, thin strokes that broke up in black and white hold together, and letters lost at an end show.
  const right = Math.max(...line.map((blob) => blob.x1));
  const from = Math.min(line[0]!.x0 - capital * 0.6, right - capital * LINE_WIDTH);
  const to = Math.max(right + capital * 0.6, line[0]!.x0 + capital * LINE_WIDTH);
  const strongest = [...depth.data].filter((_, i) => kept.has(label[i]!)).sort((a, b) => a - b);
  const full = strongest[Math.floor(strongest.length * 0.7)] ?? 1;
  const grey = createGray(width, bottom - top);
  for (let i = 0; i < grey.data.length; i++) {
    const x = i % width;
    const within = x >= from && x <= to && !ruled[top * width + i];
    grey.data[i] = within ? 255 - Math.min(255, (255 * depth.data[top * width + i]!) / full) : 255;
  }
  return { image, grey, top, letters: line.length };
}

/** The line of small print in `strip`, whose capitals are `capital` pixels tall, dark on light or light on dark. */
export function findLetterLine(strip: GrayImage, capital: number): LetterLine | null {
  const dark = darkLine(strip, capital);
  const negative = { ...strip, data: strip.data.map((value) => 255 - value) };
  const light = darkLine(negative, capital);
  return (light?.letters ?? 0) > (dark?.letters ?? 0) ? light : dark;
}
