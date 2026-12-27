/**
 * Cuts the collector line out of the photo for OCR. The text is tiny (about
 * 7 card pixels tall at 488×680), so the band is warped straight from the
 * frame at several times canonical scale rather than from the rectified card,
 * keeping whatever detail the camera captured. Lines are then found inside the
 * band, like the title, which absorbs small registration errors.
 */
import type { Box, GrayImage, RgbaImage } from '../vision/image';
import { cropGray, toGray } from '../vision/image';
import { warpQuad } from '../vision/rectify';
import { boxCorners, type CardMapping } from './fingerprint';
import { findLetterLine } from './letterLine';
import { binarizeLine, pad, stretched, strokeProfile } from './titleCrop';

export interface CollectorRegion {
  /** Band to search, in card pixels. */
  search: Box;
  /** Height of one collector line, in card pixels. */
  lineHeight: number;
  /** At most this many lines are read: the lowest of the strong ones. */
  maxLines: number;
  /** Characters a collector line may contain. COLLECTOR_CHARACTERS when not given. */
  characters?: string;
  /**
   * Characters for reading a number line again when the first read found no
   * number. COLLECTOR_NUMBER_CHARACTERS when not given.
   */
  numberCharacters?: string;
  /**
   * The line prints some text white on a dark box (Pokémon's set code and
   * language, "JTG EN"). Binarized, such a box is one black blob; its inside
   * is turned back into dark text on white before OCR.
   */
  reversedBoxes?: boolean;
  /**
   * How tall the line's capitals are, in card pixels, where it is one line of
   * small print on a shaded strip between two rules (Yu-Gi-Oh!'s set code).
   * The line is then found by its letters (letterLine.ts), not by the most ink.
   */
  capitalHeight?: number;
  /** Other places the line is printed on some cards, read when the first gives no set and number. */
  alternatives?: readonly Box[];
}

export interface CollectorLineCrop {
  /** Black text on white, padded, ready for OCR. */
  image: GrayImage;
  /** Contrast-stretched grey, to try when `image` reads poorly. */
  alternative: GrayImage;
  /** Where the line was found, in card pixels. */
  box: Box;
}

/** Band pixels per card pixel. Tesseract reads 25–40 px tall capitals best. */
const SCALE = 4;
const PADDING = 10;
/**
 * A gap this wide (card pixels) ends the useful text: what follows is the
 * holofoil stamp, the ™ line or the artist's name, never the set or number.
 * Word gaps, even "405      R", are narrower.
 */
const END_GAP = 34;
/**
 * Lines are found by the ink in this share of the band from its left edge,
 * where both collector lines start: across the whole band, the artist's name
 * outweighs a short "R 0230" line (6 characters against 20 or more), which
 * then fell below the strength threshold and went unread (round 8: TRK). A
 * quarter covers "R 0230" and "TRK • EN" alike (0.4 left the set line's name
 * still outweighing the number on some cards; measured on the eval sets).
 */
const LINE_FINDING_SHARE = 0.25;

/** A blob this solid (ink over its bounding box), as tall as the line, is a box with text inside. */
const BOX_FILL = 0.45;
/** A box runs the line's whole height; letters and digits, even bold ones run together, about half. */
const BOX_HEIGHT = 0.8;

/**
 * Turns solid dark boxes in a binarized line (black ink on white) inside out,
 * so white text printed on them reads as black text on white. A box is an
 * ink blob nearly the line's height (BOX_HEIGHT), at least 0.8 times as wide
 * as it is tall, that fills BOX_FILL of its bounding box: letters and digits
 * are shorter, even bold italic ones that run together into one blob as wide
 * as a box (Pokémon's "078"). The box itself turns white,
 * and so does the paper around its rounded corners; only what the box
 * encloses turns black.
 */
export function invertSolidBoxes(image: GrayImage): GrayImage {
  const { width, height, data } = image;
  const label = new Int32Array(width * height).fill(-1);
  const ink = (i: number) => data[i]! < 128;
  const neighbours = (i: number, x0: number, y0: number, x1: number, y1: number): number[] => {
    const x = i % width;
    const y = (i - x) / width;
    return [x > x0 ? i - 1 : -1, x < x1 ? i + 1 : -1, y > y0 ? i - width : -1, y < y1 ? i + width : -1].filter((j) => j >= 0);
  };
  let out: GrayImage | null = null;
  for (let start = 0, id = 0; start < data.length; start++) {
    if (label[start] !== -1 || !ink(start)) continue;
    const box = { x0: width, y0: height, x1: -1, y1: -1 };
    let count = 0;
    const stack = [start];
    label[start] = id;
    while (stack.length > 0) {
      const i = stack.pop()!;
      const x = i % width;
      const y = (i - x) / width;
      count++;
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x);
      box.y0 = Math.min(box.y0, y);
      box.y1 = Math.max(box.y1, y);
      for (const j of neighbours(i, 0, 0, width - 1, height - 1)) {
        if (label[j] === -1 && ink(j)) {
          label[j] = id;
          stack.push(j);
        }
      }
    }
    const w = box.x1 - box.x0 + 1;
    const h = box.y1 - box.y0 + 1;
    const blob = id++;
    if (h < height * BOX_HEIGHT || w < h * 0.8 || count < w * h * BOX_FILL) continue;

    // Paper inside the bounding box that reaches its edge is outside the box (its rounded corners).
    const outside = new Uint8Array(w * h);
    const local = (i: number) => {
      const x = i % width;
      return ((i - x) / width - box.y0) * w + (x - box.x0);
    };
    const fill: number[] = [];
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const i = y * width + x;
        const edge = x === box.x0 || x === box.x1 || y === box.y0 || y === box.y1;
        if (edge && label[i] !== blob && !outside[local(i)]) {
          outside[local(i)] = 1;
          fill.push(i);
        }
      }
    }
    while (fill.length > 0) {
      for (const j of neighbours(fill.pop()!, box.x0, box.y0, box.x1, box.y1)) {
        if (label[j] !== blob && !outside[local(j)]) {
          outside[local(j)] = 1;
          fill.push(j);
        }
      }
    }
    out ??= { width, height, data: data.slice() };
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const i = y * width + x;
        // The box turns white, and what it encloses inside out (a white "O" on it keeps its hole).
        if (label[i] === blob) out.data[i] = 255;
        else if (!outside[local(i)]) out.data[i] = ink(i) ? 255 : 0;
      }
    }
  }
  return out ?? image;
}

/** Whites out everything after the first gap of `gap` empty columns that follows some ink. */
export function cutAtGap(image: GrayImage, gap: number): GrayImage {
  const { width, height, data } = image;
  let seenInk = false;
  let empty = 0;
  for (let x = 0; x < width; x++) {
    let ink = false;
    for (let y = 0; y < height && !ink; y++) ink = data[y * width + x]! < 128;
    if (ink) {
      seenInk = true;
      empty = 0;
    } else if (seenInk && ++empty >= gap) {
      const out = { width, height, data: data.slice() };
      for (let y = 0; y < height; y++) out.data.fill(255, y * width + x - empty + 1, (y + 1) * width);
      return out;
    }
  }
  return image;
}

/**
 * Up to `max` non-overlapping windows of `height` rows with the most stroke
 * energy, keeping only those with at least `floor` of the strongest one's.
 * Returned top to bottom.
 */
export function findTextLines(profile: Float32Array, height: number, max: number, floor = 0.35): number[] {
  const window = Math.min(height, profile.length);
  const sums: number[] = [];
  for (let top = 0; top + window <= profile.length; top++) {
    let sum = 0;
    for (let y = top; y < top + window; y++) sum += profile[y]!;
    sums.push(sum);
  }
  const chosen: number[] = [];
  const order = sums.map((sum, top) => ({ sum, top })).sort((a, b) => b.sum - a.sum);
  const best = order[0]?.sum ?? 0;
  for (const { sum, top } of order) {
    if (chosen.length >= max || sum < best * floor || sum <= 0) break;
    // Lines may sit close together, but never overlap by more than a fifth.
    if (chosen.some((other) => Math.abs(other - top) < window * 0.8)) continue;
    chosen.push(top);
  }
  return chosen.sort((a, b) => a - b);
}

/** The one line of small print in the band, if it has letters. */
function letterLines(band: GrayImage, region: CollectorRegion, capital: number): CollectorLineCrop[] {
  const line = findLetterLine(band, capital);
  if (!line) return [];
  const { image, grey, top } = line;
  // The grey reads more often (149 of 171 clean scans' numbers against 137 of 185), so it goes first.
  const box = { x: region.search.x, y: region.search.y + top / SCALE, width: region.search.width, height: image.height / SCALE };
  return [{ image: pad(grey, PADDING), alternative: pad(image, PADDING), box }];
}

export function cropCollectorLines(frame: RgbaImage, mapping: CardMapping, region: CollectorRegion): CollectorLineCrop[] {
  const { search } = region;
  const width = Math.round(search.width * SCALE);
  const height = Math.round(search.height * SCALE);
  const band = toGray(warpQuad(frame, boxCorners(mapping, search), { width, height }));
  if (region.capitalHeight) return letterLines(band, region, region.capitalHeight * SCALE);
  const lineHeight = Math.round(region.lineHeight * SCALE);
  // The collector line is the bottom of the band: anything found above its rows is the end of
  // the text box, so only the lowest lines are read.
  const left = cropGray(band, { x: 0, y: 0, width: Math.round(band.width * LINE_FINDING_SHARE), height: band.height });
  const tops = findTextLines(strokeProfile(left), lineHeight, region.maxLines + 1).slice(-region.maxLines);
  const margin = Math.round(lineHeight * 0.2);
  return tops.map((top) => {
    const y0 = Math.max(0, top - margin);
    const y1 = Math.min(band.height, top + lineHeight + margin);
    const line: GrayImage = { width: band.width, height: y1 - y0, data: band.data.slice(y0 * band.width, y1 * band.width) };
    // The whole line decides which colour is ink: a strip of frame edge caught at the top or
    // bottom must not outvote the dark border the text sits on.
    const { image: binary, inverted } = binarizeLine(line, 1);
    const image = region.reversedBoxes ? invertSolidBoxes(binary) : binary;
    return {
      image: pad(cutAtGap(image, END_GAP * SCALE), PADDING),
      alternative: pad(stretched(line, inverted), PADDING),
      box: { x: search.x, y: search.y + y0 / SCALE, width: search.width, height: (y1 - y0) / SCALE },
    };
  });
}
