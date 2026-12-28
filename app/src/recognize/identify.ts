/**
 * Stage 3, exact printing: combines the title's name candidates (signal A),
 * the collector line (B) and the art and card fingerprints (C) into ranked
 * printings with a confidence. When the title is unsure, the fingerprints are
 * searched across every printing and the collector line is looked up on its
 * own, so a card whose title can't be read can still be found.
 */
import type { CardRegions, CollectorMatch, CollectorReading, GameAdapter } from '../games/adapter';
import type { Catalog, CatalogPrinting, FingerprintTable } from '../games/catalog';
import { collectorNumberCore, type CollectorIndex } from '../games/collectorIndex';
import type { Printing } from '../games/types';
import type { Quad } from '../vision/geometry';
import type { GrayImage, RgbaImage } from '../vision/image';
import { cropCollectorLines } from './collectorCrop';
import { numberMisreadCost } from './digitMisreads';
import {
  canvasFromFrame,
  cornersMapping,
  deglared,
  distanceAt,
  FINGERPRINT_WORDS,
  fingerprintAt,
  toWords,
  type CardMapping,
  type CardPlacement,
} from './fingerprint';
import { COLLECTOR_CHARACTERS, COLLECTOR_NUMBER_CHARACTERS, type OcrEngine } from './ocr';
import { normalizeName } from './nameSearch';
import type { NameCandidate, TitleMatch } from './titleMatch';

export type Signal = 'title' | 'hash' | 'collector';

export interface PrintingCandidate {
  printing: Printing;
  /** What ranks the candidates. */
  score: number;
  /** Title similarity of this printing's name, 0 when the title didn't suggest it. */
  title: number;
  /** Art + card hash distance (0–128) at the best registration; null without a fingerprint. */
  hashDistance: number | null;
  /** How the collector line fits; null when none was read. */
  collector: CollectorMatch | null;
  /** The signals that put this name forward. */
  sources: Signal[];
}

export interface PrintingIdentification {
  /** Best first, at most five. */
  candidates: PrintingCandidate[];
  /** 0–1, that the top candidate is the right printing: nameConfidence × printingConfidence. */
  confidence: number;
  /** 0–1, that the top candidate's name is right. */
  nameConfidence: number;
  /** 0–1, that the top candidate is the right printing of its name. */
  printingConfidence: number;
  collector: CollectorReading | null;
  /** Which outline the card was registered with ('card', or one of the regions' outlines). */
  outline: string;
  /** True when the fingerprints say the card is the other way up from what the title reading assumed. */
  turned: boolean;
  /** The collector line crops that were read, when keepImages is set. */
  collectorCrops?: GrayImage[];
  /** With a set lock: the top candidate's name has no printing in the locked sets. */
  outsideLock: boolean;
}

export interface IdentifyInput {
  frame: RgbaImage;
  /** In reading order, upright as far as the title reading could tell. */
  corners: Quad;
  /** Whether the title read well enough to trust which way up the card is. */
  orientationKnown: boolean;
  title: TitleMatch;
  game: Pick<GameAdapter, 'regions' | 'parseCollectorLine' | 'matchCollector' | 'printingPrior' | 'lockedSets' | 'logoNames' | 'languagePrintings'>;
  catalog: Catalog;
  collectors: CollectorIndex | null;
  ocr: OcrEngine;
  /**
   * The batch is locked to these sets (the data source's codes): a name's
   * printings from other sets are left out whenever it has one in them, and a
   * name with none in them ranks a little lower and is flagged `outsideLock`.
   */
  lockSets?: readonly string[];
  /**
   * The batch's language. Where the game indexes a printing per language
   * (`languagePrintings`), a name with no printing in it ranks lower, and
   * isn't a rival for the art: the same card in another language.
   */
  language?: string;
  keepImages?: boolean;
  lap?: (stage: string) => void;
  /** Collects which paths were taken (see Recognition.trace). */
  trace?: string[];
}

/** Card units around the card kept for fingerprinting, enough for the widest outline guess. */
const CANVAS_MARGIN = 56;
/** A title match this confident is taken as the name, unless the artwork disagrees. */
const SURE_TITLE = 0.9;
/** Global fingerprint hits kept for a closer look. */
const GLOBAL_HITS = 12;
/** Farther than this (of 128 bits), a fingerprint is a different card. */
const GLOBAL_MAX_DISTANCE = 26;
/** This close, the artwork is a match. */
const ART_MATCH = 14;
/**
 * Farther than this, the artwork is another card outright: unrelated
 * fingerprints differ by about 64 of 128 bits, while a true match under glare
 * or a misplaced outline stays under about 40.
 */
const ART_CONTRADICTS = 48;
/** The most a name, or a printing, can be trusted when every printing of it has plainly other artwork. */
const CONTRADICTED_CAP = 0.5;
/**
 * …unless the title read the name almost whole and the collector line names
 * the same card: then the artwork is the card's own under glare (round 11,
 * foils under the flashlight: Tenacious Drone, title 0.98, its number read
 * exactly, art 50; Academy Instructor, title 0.99, its set read, art 56).
 * OCR making a real name out of texture (the veto's reason) doesn't also read
 * that card's number, or its set code at 0.97.
 */
const VETO_LIFT_TITLE = 0.95;
const VETO_LIFT_TITLE_SET_ONLY = 0.97;
/**
 * A collector number misread by a likely swap or two (see digitMisreads.ts)
 * names one of the title's printings when its number costs at most this, and
 * every printing with another number costs at least this much more.
 */
const NEAR_NUMBER_COST = 0.5;
const NEAR_NUMBER_MARGIN = 1;
/**
 * The most a printing can be trusted when a misread number is what made it
 * sure: it is put first, never auto-accepted. On the owner's logs (rounds
 * 9–11), 9 of 12 such picks were right; in the other 3 the number read was no
 * part of the card's own (Smoldering Marsh 307 read as 617 and 817, nearest
 * 517). When the artwork alone already settled the printing, the near number
 * only agrees, and nothing is capped.
 */
const NEAR_NUMBER_CAP = 0.85;
/** The printing share from which the artwork alone settles a printing (the auto-accept bar). */
const ART_ALONE_SURE = 0.9;
const TOP = 5;
/**
 * Score taken off a name with no printing in the batch's locked sets: enough
 * to settle a near tie in favour of a card from those sets, not to bury a card
 * that plainly is something else (it is shown, flagged, for review).
 */
const OUTSIDE_LOCK_PENALTY = 0.3;
/**
 * …unless its title wasn't read about as clearly as a card is added on: then
 * the lock decides. Round 10, locked to TRK: "ie Physician 44" put Grim
 * Physician THB (title 0.72, art 50) ahead of Photosynthetic Physician TRK
 * (art 26). A clearly read card from another set (Bristly Bill SDS 15, Ezri
 * Dax TRC 221) still comes first, flagged.
 */
const OUTSIDE_LOCK_CLEAR_TITLE = 0.85;
const OUTSIDE_LOCK_PENALTY_UNCLEAR = 1;
/**
 * A name with no printing in the batch's language (Pikachu in a Japanese
 * batch, whose Japanese printing has the same art): a title read clearly
 * still wins, but a title that read nothing doesn't pick the language.
 */
const OTHER_LANGUAGE_PENALTY = 1;
/**
 * With a set lock, nearest fingerprints from the locked sets this close join
 * the candidates too, though farther than GLOBAL_MAX_DISTANCE: the lock makes
 * them likely, and a foil under glare stays near 30 (round 10: Isolinear
 * Processor TRK 266 untitled, while Battlefield Forge TRC came at 24).
 */
const LOCKED_GLOBAL_MAX = 34;
/**
 * A sure title whose printings' art is at least this close needs no search of
 * every fingerprint: a flashlight's hotspot keeps true matches around 12–24.
 */
const SURE_TITLE_ART = 24;
/** A collector number names at most this many cards across the locked sets before it is ignored. */
const LOCKED_NUMBER_NAMES = 3;
/**
 * The art settles the printing (and the collector line is skipped) when the
 * best printing is this close… (a flashlight's hotspot keeps true matches
 * around 12–18 even after it is painted over)
 */
const ART_SETTLES = 18;
/** …and holds this share of the printing evidence among the name's printings (see printingConfidence). */
const ART_SETTLES_SHARE = 0.97;
/** The distance a printing without a fingerprint counts as, in printing evidence. */
const NO_FINGERPRINT_DISTANCE = 24;
/**
 * Names that read nearly alike ("A Good Day to Die", "A Good Day to Pie") are
 * told apart by the artwork when the title's name has a printing at least this
 * close (a true match under a flashlight's glare stays around here)…
 */
const ART_TIE_BREAK = 36;
/** …and every printing of each look-alike name is at least this far, and this much farther. */
const ART_TIE_RIVAL = 44;
const ART_TIE_GAP = 14;
/** A title read at least this similar to its name, with at least this many letters, can be settled by the art. */
const TIE_BREAK_SIMILARITY = 0.9;
const TIE_BREAK_LETTERS = 6;
/**
 * A name and the same name with a logo ("Dudunsparce", "Dudunsparce ex") read
 * exactly alike, so the art must settle it: the name's art at most
 * ART_TIE_BREAK away, and every printing of the others at least this much
 * farther. Not an absolute limit as for look-alike names: two Pokémon cards
 * of one frame style are only 30–40 bits apart.
 */
const LOGO_ART_GAP = 16;
/**
 * What a title that names such a family vouches for when the art can't tell
 * which of them this is: enough that the card counts as read (not taken for
 * an unreadable outline), never enough to accept it unseen.
 */
const LOGO_UNTOLD_CAP = 0.6;

/** The real card's place in the detected outline's own coordinates, given where that outline lies on the card. */
export function placementFor(outline: { x: number; y: number; width: number; height: number }, size: { width: number; height: number }): CardPlacement {
  const kx = size.width / outline.width;
  const ky = size.height / outline.height;
  return [-outline.x * kx, -outline.y * ky, (size.width - outline.x) * kx, (size.height - outline.y) * ky];
}

/** `mapping` (detected outline → frame) preceded by the card → outline step of a placement. */
export function placedMapping(mapping: CardMapping, placement: CardPlacement, size: { width: number; height: number }): CardMapping {
  const kx = (placement[2] - placement[0]) / size.width;
  const ky = (placement[3] - placement[1]) / size.height;
  const m = mapping;
  return [
    m[0] * kx,
    m[1] * ky,
    m[0] * placement[0] + m[1] * placement[1] + m[2],
    m[3] * kx,
    m[4] * ky,
    m[3] * placement[0] + m[4] * placement[1] + m[5],
    m[6] * kx,
    m[7] * ky,
    m[6] * placement[0] + m[7] * placement[1] + m[8],
  ];
}

const turnCorners = (corners: Quad): Quad => [corners[2], corners[3], corners[0], corners[1]];

interface Query {
  words: Uint32Array;
  turned: boolean;
  outline: string;
  mapping: CardMapping;
  placement: CardPlacement;
}

/** The card's fingerprint under each registration guess (the outline, the frame line, a sleeve), and turned over unless the way up is known. */
function fingerprintQueries(
  frame: RgbaImage,
  corners: Quad,
  regions: CardRegions,
  orientationKnown: boolean,
  hasFingerprints: boolean,
  outlineOnly = false,
): Query[] {
  const size = regions.size;
  const placements = [
    { id: 'card', placement: [0, 0, size.width, size.height] as CardPlacement },
    ...(outlineOnly ? [] : regions.outlines.map((outline) => ({ id: outline.id, placement: placementFor(outline.box, size) }))),
  ];
  const queries: Query[] = [];
  for (const turned of orientationKnown ? [false] : [false, true]) {
    const mapping = cornersMapping(turned ? turnCorners(corners) : corners, size);
    if (!mapping) continue;
    const canvas = hasFingerprints ? canvasFromFrame(frame, mapping, size, CANVAS_MARGIN) : null;
    for (const { id, placement } of placements) {
      queries.push({
        words: canvas ? toWords(fingerprintAt(canvas, regions, placement)) : new Uint32Array(0),
        turned,
        outline: id,
        mapping,
        placement,
      });
    }
    // A flashlight's hotspot on the card: also the card with it painted over, which is closer
    // to the index's clean scans. Cards without one get exactly the queries they always did.
    const fixed = canvas ? deglared(canvas, size) : null;
    if (fixed) {
      for (const { id, placement } of placements) {
        queries.push({ words: toWords(fingerprintAt(fixed, regions, placement)), turned, outline: id, mapping, placement });
      }
    }
  }
  return queries;
}

/** Set bits in a 32-bit word, inlined by hand for the table scan below. */
const bits = (v: number): number => {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24);
};

/** An axis-aligned rectangle in frame pixels: [x0, y0, x1, y1]. */
export type FrameBox = readonly [number, number, number, number];

/**
 * How closely the artwork inside each upright rectangle matches anything in
 * the index: the smallest fingerprint distance (of 128 bits), either way up,
 * in one pass over the fingerprint table. Null without fingerprints. For
 * choosing among guesses at where a card is: the right guess matches some
 * printing far better than the wrong ones match any. Every rectangle is
 * sampled from one canvas of the whole frame (and one turned over), so dozens
 * cost little more than one.
 */
export async function nearestArt(frame: RgbaImage, boxes: readonly FrameBox[], regions: CardRegions, catalog: Catalog): Promise<number[] | null> {
  if (!(await catalog.hasFingerprints())) return null;
  const table = await catalog.fingerprintTable();
  if (!table) return null;
  const { width: w, height: h } = frame;
  const whole = { width: w, height: h };
  const corner = (x: number, y: number) => ({ x: x - 0.5, y: y - 0.5 });
  const upright = cornersMapping([corner(0, 0), corner(w, 0), corner(w, h), corner(0, h)], whole);
  const turned = cornersMapping([corner(w, h), corner(0, h), corner(0, 0), corner(w, 0)], whole);
  if (!upright || !turned) return null;
  const canvases = [canvasFromFrame(frame, upright, whole, 0), canvasFromFrame(frame, turned, whole, 0)] as const;

  // Each box's fingerprint, upright then turned over: 4 words each.
  const count = boxes.length * 2;
  const query = new Uint32Array(count * 4);
  boxes.forEach(([x0, y0, x1, y1], q) => {
    query.set(toWords(fingerprintAt(canvases[0], regions, [x0, y0, x1, y1])), q * 8);
    query.set(toWords(fingerprintAt(canvases[1], regions, [w - x1, h - y1, w - x0, h - y0])), q * 8 + 4);
  });
  const best = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
  for (const { words, rows } of table.shards) {
    for (let row = 0; row < rows; row++) {
      const o = row * table.rowWords;
      const w0 = words[o]!;
      const w1 = words[o + 1]!;
      const w2 = words[o + 2]!;
      const w3 = words[o + 3]!;
      if ((w0 | w1 | w2 | w3) === 0) continue;
      for (let k = 0; k < count; k++) {
        const b = k * 4;
        const d = bits(query[b]! ^ w0) + bits(query[b + 1]! ^ w1) + bits(query[b + 2]! ^ w2) + bits(query[b + 3]! ^ w3);
        if (d < best[k]!) best[k] = d;
      }
    }
  }
  return boxes.map((_, q) => Math.min(best[q * 2]!, best[q * 2 + 1]!));
}

/**
 * For each card outline, how far its artwork is from the nearest in the
 * whole index (either way up): the art check for a card inferred around a
 * piece of it (recognize/pipeline.ts). Null without fingerprints.
 */
export async function nearestArtOfCards(frame: RgbaImage, cards: readonly Quad[], regions: CardRegions, catalog: Catalog): Promise<number[] | null> {
  if (cards.length === 0 || !(await catalog.hasFingerprints())) return null;
  const table = await catalog.fingerprintTable();
  if (!table) return null;
  const size = regions.size;
  const query = new Uint32Array(cards.length * 8);
  for (const [q, corners] of cards.entries()) {
    for (const [k, turned] of [false, true].entries()) {
      const mapping = cornersMapping(turned ? turnCorners(corners) : corners, size);
      if (!mapping) continue;
      const canvas = canvasFromFrame(frame, mapping, size, CANVAS_MARGIN);
      query.set(toWords(fingerprintAt(canvas, regions, [0, 0, size.width, size.height])).subarray(0, 4), q * 8 + k * 4);
    }
  }
  const count = cards.length * 2;
  const best = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
  for (const { words, rows } of table.shards) {
    for (let row = 0; row < rows; row++) {
      const o = row * table.rowWords;
      const w0 = words[o]!;
      const w1 = words[o + 1]!;
      const w2 = words[o + 2]!;
      const w3 = words[o + 3]!;
      if ((w0 | w1 | w2 | w3) === 0) continue;
      for (let k = 0; k < count; k++) {
        const b = k * 4;
        if ((query[b]! | query[b + 1]! | query[b + 2]! | query[b + 3]!) === 0) continue;
        const d = bits(query[b]! ^ w0) + bits(query[b + 1]! ^ w1) + bits(query[b + 2]! ^ w2) + bits(query[b + 3]! ^ w3);
        if (d < best[k]!) best[k] = d;
      }
    }
  }
  return cards.map((_, q) => Math.min(best[q * 2]!, best[q * 2 + 1]!));
}

/**
 * The GLOBAL_HITS rows of the whole fingerprint table nearest to any of the
 * queries, nearest first. Written as one tight loop with nothing allocated
 * per row (about 111k rows times a few queries): Safari's JIT keeps the
 * object-per-comparison version an order of magnitude slower than V8 does.
 * A query's art half alone already at least as far as the worst kept hit can't
 * get in, so its card half is skipped. The result is exactly what comparing
 * every row in full gives.
 */
function nearestRows(queries: readonly Query[], table: FingerprintTable): { shard: number; row: number; distance: number }[] {
  const count = queries.length;
  const query = new Uint32Array(count * 4);
  queries.forEach((q, i) => query.set(q.words.subarray(0, 4), i * 4));
  const hits: { shard: number; row: number; distance: number }[] = [];
  let worst = Number.POSITIVE_INFINITY;
  for (const { shard, words, rows } of table.shards) {
    for (let row = 0; row < rows; row++) {
      const o = row * table.rowWords;
      const w0 = words[o]!;
      const w1 = words[o + 1]!;
      const w2 = words[o + 2]!;
      const w3 = words[o + 3]!;
      if ((w0 | w1 | w2 | w3) === 0) continue;
      const bound = hits.length < GLOBAL_HITS ? Number.POSITIVE_INFINITY : worst;
      let best = Number.POSITIVE_INFINITY;
      for (let k = 0; k < count; k++) {
        const b = k * 4;
        const art = bits(query[b]! ^ w0) + bits(query[b + 1]! ^ w1);
        if (art >= best || art >= bound) continue;
        const d = art + bits(query[b + 2]! ^ w2) + bits(query[b + 3]! ^ w3);
        if (d < best) best = d;
      }
      if (best < bound) {
        hits.push({ shard, row, distance: best });
        hits.sort((a, b) => a.distance - b.distance);
        if (hits.length > GLOBAL_HITS) hits.pop();
        worst = hits[hits.length - 1]!.distance;
      }
    }
  }
  return hits;
}

/** The query nearest to a printing's fingerprint (or to the nearest of several, one row each; see GameIndex.artworksByName). */
function minDistance(queries: readonly Query[], table: Uint32Array): { distance: number; query: Query } {
  let best = Number.POSITIVE_INFINITY;
  let which = queries[0]!;
  for (let row = 0; row * FINGERPRINT_WORDS < table.length; row++) {
    for (const query of queries) {
      const d = distanceAt(query.words, table, row);
      const sum = d.art + d.card;
      if (sum < best) {
        best = sum;
        which = query;
      }
    }
  }
  return { distance: best, query: which };
}

/**
 * Hash distance (of 128 bits) → evidence, from about 1 down to -0.3. True
 * matches sit under about 12 and unrelated cards around 30; in between, a few
 * bits either way are noise, so the curve is flat at both ends and steep in
 * the middle. Art that clearly doesn't match counts against a printing, so a
 * junk title reading can't outvote a good fingerprint. No fingerprint is 0.
 */
export function hashEvidence(distance: number | null): number {
  if (distance === null) return 0;
  // A small linear part still prefers the closer of two near-identical scans.
  return 1.2 / (1 + Math.exp((distance - 15) / 2.5)) - 0.3 + 0.1 * Math.max(0, 1 - distance / 26);
}

const WEIGHTS = { title: 2, hash: 1.5, collector: 1.2 };

/**
 * The collector number read with a digit or two misread (round 11: a Doctor
 * Who card's 5 read as 6 or 8, so no printing had the number read): when the
 * title is sure of the name and none of its printings has the number read,
 * the printings whose number is a likely misreading of it, and clearly the
 * likeliest, get it as `close`. Only ever among that name's printings, and
 * printings with the same number still split the share between them.
 */
function nearNumber(scored: PrintingCandidate[], collector: CollectorReading | null, title: TitleMatch, trace: string[]): void {
  const name = title.confidence >= SURE_TITLE ? title.candidates[0]?.name : undefined;
  if (!name || !collector || collector.wholeCode || collector.numbers.length === 0) return;
  const own = scored.filter((c) => c.printing.name === name);
  if (own.length < 2 || own.some((c) => c.collector?.number === 'exact')) return;
  const cores = own.map((c) => collectorNumberCore(c.printing.number));
  const costs = cores.map((core) => (core === null ? Number.POSITIVE_INFINITY : Math.min(...collector.numbers.map((read) => numberMisreadCost(read, core)))));
  const best = Math.min(...costs);
  if (best > NEAR_NUMBER_COST) return;
  const bestCores = new Set(cores.filter((_, i) => costs[i] === best));
  const runnerUp = Math.min(Number.POSITIVE_INFINITY, ...costs.filter((_, i) => !bestCores.has(cores[i]!)));
  if (runnerUp - best < NEAR_NUMBER_MARGIN) return;
  const conflict = collector.looseNumbers ? -0.2 : -0.6;
  const close = collector.looseNumbers ? 0.25 : 0.5;
  own.forEach((candidate, i) => {
    if (costs[i] !== best || !candidate.collector || candidate.collector.number !== 'conflict') return;
    const score = candidate.collector.score - conflict + close;
    candidate.score += WEIGHTS.collector * (score - candidate.collector.score);
    candidate.collector = { ...candidate.collector, number: 'close', score };
  });
  trace.push('collector:near');
}

/**
 * The names the title reads exactly as its best one. Only for games whose
 * names may end in a logo (GameAdapter.logoNames): there the name dictionary
 * gives "Dudunsparce" as a face of Dudunsparce ex, and both read the same.
 * Otherwise just the best name, as before.
 */
export function sameReadingAs(title: TitleMatch, game: Pick<GameAdapter, 'logoNames'>): string[] {
  const top = title.candidates[0];
  if (!top) return [];
  if (!game.logoNames) return [top.name];
  const key = (candidate: NameCandidate) => normalizeName(candidate.matchedFace ?? candidate.name);
  return title.candidates.filter((c) => c === top || (c.similarity === top.similarity && key(c) === key(top))).map((c) => c.name);
}

/** Softmax share of the first of `scores`. */
function share(scores: readonly number[], index: number): number {
  const max = Math.max(...scores);
  const total = scores.reduce((sum, score) => sum + Math.exp(score - max), 0);
  return Math.exp(scores[index]! - max) / total;
}

export async function identifyPrinting(input: IdentifyInput): Promise<PrintingIdentification> {
  const { frame, game, catalog, title } = input;
  const locked = (input.lockSets ?? []).filter(Boolean).map((set) => set.toLowerCase());
  // The game may add sets whose cards come with the locked ones (MTG: their tokens).
  const lock = locked.length > 0 ? new Set(input.game.lockedSets?.(locked) ?? locked) : null;
  const { regions } = game;
  const size = regions.size;
  const lap = input.lap ?? (() => {});
  const trace = input.trace ?? [];

  // Fingerprints of the card under each registration guess (and turned over, if unsure).
  const hasFingerprints = await catalog.hasFingerprints();
  const queries = fingerprintQueries(frame, input.corners, regions, input.orientationKnown, hasFingerprints);
  if (queries.length > 0 && queries.length > (input.orientationKnown ? 1 : 2) * (1 + regions.outlines.length)) trace.push('deglared');
  if (!input.orientationKnown) trace.push('orientation-unknown');
  lap('fingerprint');

  // The candidate pool: printings of every name any signal puts forward.
  const pool = new Map<string, { entries: CatalogPrinting[]; sources: Set<Signal> }>();
  const addNames = async (names: readonly string[], source: Signal) => {
    const fresh = names.filter((name) => !pool.has(name));
    const loaded = await Promise.all(fresh.map((name) => catalog.printings(name).catch(() => [] as CatalogPrinting[])));
    fresh.forEach((name, i) => pool.set(name, { entries: loaded[i]!, sources: new Set() }));
    for (const name of names) pool.get(name)!.sources.add(source);
  };
  const titleSimilarity = new Map(title.candidates.map((candidate) => [candidate.name, candidate.similarity]));
  // Names the title reads exactly as its best one: a name and the same name with a logo after it.
  const sameReading = sameReadingAs(title, game);
  // A sure title needs only its own printings; each other name could cost a shard download.
  const titleNames = title.candidates.map((candidate) => candidate.name);
  await addNames(title.confidence >= SURE_TITLE ? sameReading : titleNames, 'title');

  const distances = new Map<string, { distance: number; query: Query }>();
  const measure = () => {
    if (!hasFingerprints) return;
    for (const { entries } of pool.values()) {
      for (const { printing, fingerprint } of entries) {
        if (fingerprint && !distances.has(printing.id)) distances.set(printing.id, minDistance(queries, fingerprint));
      }
    }
  };
  measure();

  // No confident title, or nothing that looks like it: search every fingerprint. (On a phone the
  // search mostly costs loading the hits' printings, so it is skipped whenever the title can do.)
  const bestTitleDistance = Math.min(...[...distances.values()].map((d) => d.distance), Number.POSITIVE_INFINITY);
  if (hasFingerprints && (title.confidence < SURE_TITLE || bestTitleDistance > SURE_TITLE_ART)) {
    const table = await catalog.fingerprintTable();
    if (table) {
      const hits = nearestRows(queries, table);
      // Only hits that could be the card: near the best, and not hopelessly far from a match.
      const best = hits[0]?.distance ?? Number.POSITIVE_INFINITY;
      const near = (hit: { distance: number }) => hit.distance <= Math.min(GLOBAL_MAX_DISTANCE, Math.max(18, best + 4));
      // With a lock, also the hits from the locked sets a little farther off.
      const close = hits.filter((hit) => near(hit) || (lock !== null && hit.distance <= LOCKED_GLOBAL_MAX));
      const found = (await Promise.all(close.map((hit) => catalog.printingAt(hit.shard, hit.row, lock)))).filter(
        (entry, i) => entry !== null && (near(close[i]!) || lock!.has(entry.printing.set)),
      );
      await addNames([...new Set(found.map((entry) => entry!.printing.name))], 'hash');
      measure();
    }
    trace.push('hash-search');
    lap('hash-search');
  }

  /**
   * The title is sure of a name, and the artwork alone already picks out one of
   * its printings (in the batch's locked sets, if any): then the collector line
   * can't change the result, and its OCR, the slowest stage on a phone, is skipped.
   */
  const artSettles = (name: string | null): boolean => {
    if (!hasFingerprints || !name || title.confidence < SURE_TITLE || title.candidates[0]?.name !== name) return false;
    const entries = pool.get(name)?.entries ?? [];
    const locked = lock ? entries.filter((entry) => lock.has(entry.printing.set)) : entries;
    const looks = (locked.length > 0 ? locked : entries)
      .map((entry) => distances.get(entry.printing.id)?.distance ?? NO_FINGERPRINT_DISTANCE)
      .sort((a, b) => a - b);
    if (looks.length === 0 || looks[0]! > ART_SETTLES) return false;
    return looks.length === 1 || share(looks.map((d) => -d / 3), 0) >= ART_SETTLES_SHARE;
  };

  // Register the collector line the way the best-fitting fingerprint did.
  const ranked = [...pool.entries()].flatMap(([name, { entries }]) =>
    entries.map((entry) => ({
      name,
      entry,
      score: WEIGHTS.title * (titleSimilarity.get(name) ?? 0) + WEIGHTS.hash * hashEvidence(distances.get(entry.printing.id)?.distance ?? null),
    })),
  );
  ranked.sort((a, b) => b.score - a.score);
  const leader = ranked[0] ? distances.get(ranked[0].entry.printing.id)?.query : undefined;
  const firstQuery = leader ?? queries[0]!;
  const tries = [firstQuery];
  const identity = queries.find((query) => query.turned === firstQuery.turned && query.outline === 'card');
  // A de-glared query has its raw twin's geometry: reading the same crop twice would only cost time.
  if (identity && (identity.mapping !== firstQuery.mapping || identity.placement !== firstQuery.placement)) tries.push(identity);

  let collector: CollectorReading | null = null;
  let used = firstQuery;
  const crops: GrayImage[] = [];
  const skipCollector = artSettles(ranked[0]?.name ?? null);
  if (skipCollector) trace.push('collector:skipped');
  const bands = [regions.collector, ...(regions.collector.alternatives ?? []).map((search) => ({ ...regions.collector, search }))];
  const reads = bands.flatMap((region) => tries.map((query) => ({ region, query })));
  const codes: string[] = [];
  for (const { region, query } of skipCollector ? [] : reads) {
    const lines = cropCollectorLines(frame, placedMapping(query.mapping, query.placement, size), region);
    const texts: string[] = [];
    for (const line of lines) {
      texts.push((await input.ocr.readLine(line.image, { characters: regions.collector.characters ?? COLLECTOR_CHARACTERS })).text);
      if (input.keepImages) crops.push(line.image);
    }
    let reading = game.parseCollectorLine(texts);
    // One code that is compared whole: its other rendering often reads where this one doesn't,
    // and every reading of it so far counts.
    if (regions.collector.capitalHeight) {
      codes.push(...texts);
      reading = game.parseCollectorLine(codes);
      if (lines.length > 0 && !reading?.sets.length) {
        codes.push((await input.ocr.readLine(lines[0]!.alternative, { characters: regions.collector.characters ?? COLLECTOR_CHARACTERS })).text);
        reading = game.parseCollectorLine(codes);
      }
      if (reading) {
        collector = reading;
        used = query;
      }
      if (reading?.sets.length) break;
      continue;
    }
    // The line above the set code is the number line. If no number came out of it, read it
    // again with digits only, which stops OCR turning a 5 into an S or a 0 into a D.
    const setLine = texts.findIndex((text) => game.parseCollectorLine([text])?.sets.length);
    if (setLine > 0 && !reading?.numbers.length) {
      const digits = (await input.ocr.readLine(lines[setLine - 1]!.image, { characters: regions.collector.numberCharacters ?? COLLECTOR_NUMBER_CHARACTERS })).text;
      const again = game.parseCollectorLine([...texts, digits]);
      trace.push('collector:digits');
      if (again?.numbers.length) {
        reading = again;
        texts.push(digits);
      }
    }
    if (reading && (!collector || reading.numbers.length + reading.sets.length > collector.numbers.length + collector.sets.length)) {
      collector = reading;
      used = query;
    }
    if (collector?.numbers.length && collector.sets.length) break;
  }
  lap('collector');

  // A collector line that names a card on its own (set and number both read).
  if (collector && input.collectors && collector.numbers.length && collector.sets.length) {
    const knownSets = input.collectors.sets();
    const names = new Set<string>();
    // Exact set codes first; a look-alike only when nothing matches exactly.
    for (const wanted of ['exact', 'close'] as const) {
      for (const code of collector.sets) {
        for (const set of knownSets) {
          if (game.matchCollector({ ...collector, numbers: [], sets: [code] }, { set, number: '' }).set !== wanted) continue;
          for (const number of collector.numbers) for (const name of input.collectors.lookup(set, number)) names.add(name);
        }
      }
      if (names.size > 0) break;
    }
    if (names.size > 0 && names.size <= 3) {
      trace.push('collector:lookup');
      await addNames([...names], 'collector');
      measure();
    }
  }
  // Locked to a few sets, the number alone can name the card when the set code didn't read.
  if (collector && input.collectors && lock && collector.numbers.length && !collector.looseNumbers) {
    const names = new Set<string>();
    for (const set of lock) for (const number of collector.numbers.slice(0, 2)) for (const name of input.collectors.lookup(set, number)) names.add(name);
    if (names.size > 0 && names.size <= LOCKED_NUMBER_NAMES) {
      trace.push('lock:number-lookup');
      await addNames([...names], 'collector');
      measure();
    }
  }

  // Score every printing in the pool. When the artwork clearly matches some printing, a
  // printing whose art plainly doesn't gets no credit from the collector line: a misread number
  // can name another card entirely. (With a bad outline nothing matches, and the collector line
  // is all there is.)
  const artSettled = Math.min(...[...distances.values()].map((d) => d.distance), Number.POSITIVE_INFINITY) <= ART_MATCH;
  const contradicted = (distance: number | null) => artSettled && distance !== null && distance > GLOBAL_MAX_DISTANCE;
  // A title sure of one card isn't outvoted by a collector line naming another, unless that
  // card's art agrees: a set code fished out of OCR junk and a stray number can name any card
  // (round 8: "Dominion Saboteur" read perfectly, the collector line "…MARIT…P46" named Light of
  // Promise MAR 46, art 72 bits off).
  const sureTitleName = title.confidence >= SURE_TITLE ? title.candidates[0]?.name : undefined;
  const overrulesTitle = (name: string, distance: number | null) =>
    sureTitleName !== undefined && name !== sureTitleName && (distance === null || distance > GLOBAL_MAX_DISTANCE);
  const scored: PrintingCandidate[] = [];
  const outsideNames = new Set<string>();
  const language = game.languagePrintings ? input.language : undefined;
  const otherLanguage = new Set<string>();
  for (const [name, { entries: all, sources }] of pool) {
    // With a set lock, only the name's printings from the locked sets compete, when it has any.
    const locked = lock ? all.filter((entry) => lock.has(entry.printing.set)) : all;
    if (lock && locked.length === 0 && all.length > 0) outsideNames.add(name);
    const entries = locked.length > 0 ? locked : all;
    const clearTitle = (titleSimilarity.get(name) ?? 0) >= OUTSIDE_LOCK_CLEAR_TITLE;
    if (language && all.length > 0 && all.every((entry) => entry.printing.lang !== language)) otherLanguage.add(name);
    const penalty =
      (outsideNames.has(name) ? (clearTitle ? OUTSIDE_LOCK_PENALTY : OUTSIDE_LOCK_PENALTY_UNCLEAR) : 0) +
      (otherLanguage.has(name) ? OTHER_LANGUAGE_PENALTY : 0);
    for (const { printing } of entries) {
      const hashDistance = distances.get(printing.id)?.distance ?? null;
      const read = collector ? game.matchCollector(collector, printing) : null;
      const match = read && (contradicted(hashDistance) || overrulesTitle(name, hashDistance)) ? { ...read, score: Math.min(0, read.score) } : read;
      const titleScore = titleSimilarity.get(name) ?? 0;
      scored.push({
        printing,
        score:
          WEIGHTS.title * titleScore +
          WEIGHTS.hash * hashEvidence(hashDistance) +
          WEIGHTS.collector * (match?.score ?? 0) +
          game.printingPrior(printing) -
          penalty,
        title: titleScore,
        hashDistance,
        collector: match,
        sources: [...sources],
      });
    }
  }
  nearNumber(scored, collector, title, trace);
  scored.sort((a, b) => b.score - a.score || (b.printing.released ?? '').localeCompare(a.printing.released ?? ''));
  const top = scored[0];
  if (!top) {
    return { candidates: [], confidence: 0, nameConfidence: 0, printingConfidence: 0, collector, outline: used.outline, turned: used.turned, outsideLock: false };
  }

  // How sure the name is: each signal on its own, combined as if independent.
  const topName = top.printing.name;
  const sameName = scored.filter((candidate) => candidate.printing.name === topName);
  const nameDistance = Math.min(...sameName.map((c) => c.hashDistance ?? Number.POSITIVE_INFINITY));
  const titleTop = title.candidates[0];
  const titleAgrees = titleTop !== undefined && sameReading.includes(topName);
  let fromTitle = titleAgrees ? title.confidence : 0;
  // Names one letter apart split the title's confidence between them; the art settles which.
  if (titleAgrees && titleTop.similarity >= TIE_BREAK_SIMILARITY && topName.replace(/[^a-z]/gi, '').length >= TIE_BREAK_LETTERS && nameDistance <= ART_TIE_BREAK) {
    const rivals = title.candidates.filter((c) => c.name !== topName && c.similarity >= titleTop.similarity - 0.2);
    const rivalArt = rivals.map((rival) => {
      const printings = scored.filter((c) => c.printing.name === rival.name);
      return printings.length > 0 && printings.every((c) => c.hashDistance !== null)
        ? Math.min(...printings.map((c) => c.hashDistance!))
        : null;
    });
    if (rivals.length > 0 && rivalArt.every((d) => d !== null && d >= ART_TIE_RIVAL && d - nameDistance >= ART_TIE_GAP)) {
      fromTitle = Math.max(fromTitle, titleTop.similarity);
      trace.push('art-tie-break');
    }
  }
  // The title read the name but not its logo ("Dudunsparce" for Dudunsparce ex): only the art
  // (or the collector line, below) says which of the names that read alike this is.
  const siblings = sameReading.filter((name) => name !== topName);
  if (titleAgrees && siblings.length > 0) {
    const siblingArt = siblings.map((sibling) => {
      const printings = scored.filter((c) => c.printing.name === sibling);
      return printings.length > 0 && printings.every((c) => c.hashDistance !== null) ? Math.min(...printings.map((c) => c.hashDistance!)) : null;
    });
    const told = nameDistance <= ART_TIE_BREAK && siblingArt.every((d) => d !== null && d - nameDistance >= LOGO_ART_GAP);
    if (told) trace.push('logo-by-art');
    else fromTitle = Math.min(fromTitle, LOGO_UNTOLD_CAP);
  }
  // A collector reading only vouches for a name when that printing's art doesn't plainly
  // contradict it, even when nothing else matches either: a misread number can name another card
  // entirely, and a card found by its collector line alone goes to review unless its art agrees.
  // When the title names the same card, the two agree, and art blurred by glare is enough.
  const artLimit = titleAgrees ? ART_CONTRADICTS : GLOBAL_MAX_DISTANCE;
  const plausible = sameName.filter((c) => c.hashDistance === null || c.hashDistance <= artLimit);
  const bestMatch = plausible.reduce<CollectorMatch | null>((best, c) => (c.collector && (!best || c.collector.score > best.score) ? c.collector : best), null);
  // The number alone, with the set unread, names the printing when the title named the card and
  // only one of its printings has that number.
  const numberOnly =
    titleAgrees &&
    bestMatch?.number === 'exact' &&
    bestMatch.set === 'unread' &&
    sameName.filter((c) => c.collector?.number === 'exact').length === 1;
  const fromCollector =
    collector?.looseNumbers
      ? 0
      : bestMatch?.number === 'exact' && bestMatch.set === 'exact'
      ? 0.9
      : bestMatch?.number === 'exact' && bestMatch.set === 'close'
        ? 0.75
        : numberOnly
          ? 0.75
          : 0;
  if (titleAgrees && fromCollector > 0) trace.push('collector:agrees');
  // The same card in another language than the batch's has the same art, and is no rival.
  const rivalNames = (name: string) => name !== topName && (otherLanguage.has(topName) || !otherLanguage.has(name));
  const otherDistance = Math.min(...scored.filter((c) => rivalNames(c.printing.name)).map((c) => c.hashDistance ?? Number.POSITIVE_INFINITY));
  const fromHash =
    nameDistance <= 12 && otherDistance - nameDistance >= 10 ? 0.85 : nameDistance <= 16 && otherDistance - nameDistance >= 6 ? 0.5 : 0;
  // Every printing of the name has plainly other artwork: whatever the title or collector line
  // said (OCR can make a real name out of texture), this card is not accepted unseen.
  const otherArt = sameName.every((c) => c.hashDistance !== null && c.hashDistance > ART_CONTRADICTS);
  // The collector line naming this card, whatever its art: the number read cleanly, or the set
  // code, for one of its printings (in the locked sets, when there is a lock).
  const ownCollector = sameName.filter((c) => !lock || lock.has(c.printing.set)).map((c) => c.collector).filter((m): m is CollectorMatch => m !== null);
  const numberAgrees = !collector?.looseNumbers && ownCollector.some((m) => m.number === 'exact');
  const setAgrees = ownCollector.some((m) => m.set === 'exact' || m.set === 'close');
  const similarity = titleAgrees ? titleTop.similarity : 0;
  const vetoLifted = otherArt && !outsideNames.has(topName) && ((similarity >= VETO_LIFT_TITLE && numberAgrees) || (similarity >= VETO_LIFT_TITLE_SET_ONLY && setAgrees));
  if (vetoLifted) trace.push('art-veto-lifted');
  const cap = otherArt && !vetoLifted ? CONTRADICTED_CAP : 1;
  const nameConfidence = Math.min(cap, 1 - (1 - fromTitle) * (1 - fromCollector) * (1 - fromHash));

  // Which printing of that name: fingerprints and collector line only. Printings that look
  // the same split the share between them, so only the collector line can settle those.
  const evidenceOf = (score: (c: PrintingCandidate) => number) => sameName.map((c) => -(c.hashDistance ?? NO_FINGERPRINT_DISTANCE) / 3 + 3 * score(c));
  const evidence = evidenceOf((c) => c.collector?.score ?? 0);
  // Without the near number (its match back to a conflict), would the top printing still be sure?
  const withoutNear = evidenceOf((c) => (c.collector?.number === 'close' ? c.collector.score - (collector?.looseNumbers ? 0.45 : 1.1) : (c.collector?.score ?? 0)));
  const nearDecided = !collector?.wholeCode && top.collector?.number === 'close' && sameName.length > 1 && share(withoutNear, 0) < ART_ALONE_SURE;
  const printingConfidence = Math.min(cap, nearDecided ? NEAR_NUMBER_CAP : 1, sameName.length === 1 ? 1 : share(evidence, 0));

  if (outsideNames.has(topName)) trace.push('lock:outside');
  return {
    candidates: scored.slice(0, TOP),
    confidence: nameConfidence * printingConfidence,
    nameConfidence,
    printingConfidence,
    collector,
    outline: used.outline,
    turned: used.turned,
    outsideLock: outsideNames.has(topName),
    ...(input.keepImages ? { collectorCrops: crops } : {}),
  };
}
