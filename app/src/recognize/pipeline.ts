/**
 * Single-card recognition, end to end: detect → rectify → quality gate →
 * title OCR → fuzzy name → exact printing (collector line and fingerprints,
 * see identify.ts). Pure apart from the OCR engine and card index it is
 * handed, so the recognition worker and the Node eval run exactly the same code.
 */
import type { CardRegions, CollectorReading, GameAdapter } from '../games/adapter';
import type { Catalog } from '../games/catalog';
import type { CollectorIndex } from '../games/collectorIndex';
import { centerCardSearch, refineBox, type Box4 } from '../vision/centerCard';
import { detectCards, type CardDetection } from '../vision/detect';
import { applyHomography, distance, homography, polygonArea, type Point } from '../vision/geometry';
import type { GrayImage, RgbaImage } from '../vision/image';
import { rotateRgba180 } from '../vision/image';
import { findCards } from '../vision/multiCard';
import { assessQuality, DEFAULT_QUALITY, type QualityReport, type QualityThresholds } from '../vision/quality';
import { warpQuad } from '../vision/rectify';
import { cornersMapping, boxCorners, type CardMapping } from './fingerprint';
import { identifyPrinting, nearestArt, nearestArtOfCards, type PrintingCandidate } from './identify';
import type { NameIndex } from './nameSearch';
import type { OcrEngine, OcrLine } from './ocr';
import { cropTitle, cropTitleFromFrame, MAX_TITLE_DETAIL } from './titleCrop';
import { matchTitle, type NameCandidate, type TitleMatch } from './titleMatch';

export interface DecisionThresholds {
  /** Name confidence at or above which a card goes straight into the batch. */
  autoAccept: number;
  /** Below this, the reading is too poor to try the card upside down as well. */
  retryRotated: number;
}

/** Placeholder until the eval tunes them; see CLAUDE.md "Stage 4: Decide". */
export const DEFAULT_DECISION: DecisionThresholds = { autoAccept: 0.9, retryRotated: 0.85 };

/** What exact-printing identification needs; without it, recognition stops at the name. */
export interface PrintingSources {
  game: Pick<GameAdapter, 'regions' | 'parseCollectorLine' | 'matchCollector' | 'printingPrior' | 'lockedSets' | 'logoNames' | 'languagePrintings'>;
  catalog: Catalog;
  collectors: CollectorIndex | null;
  /** The batch's set lock (see identify.ts); a card from outside it is never auto-accepted. */
  lockSets?: readonly string[];
  /** The batch's language, for games that index a printing per language (see identify.ts). */
  language?: string;
}

export interface RecognizeOptions {
  regions: CardRegions;
  names: NameIndex;
  ocr: OcrEngine;
  printings?: PrintingSources;
  quality?: QualityThresholds;
  decision?: DecisionThresholds;
  /**
   * Read the title even when the quality gate fails. A photo can't be retaken
   * the way a live frame can, so it is still worth a try, but such a card is
   * never auto-accepted.
   */
  readDespiteQuality?: boolean;
  /**
   * When no outline is found, or the one found yields no name, look for the
   * card the photo is centred on (vision/centerCard.ts): a borderless card
   * among others touching it has no outline of its own. Photos only: it costs
   * a few hundred milliseconds. Such a card is never auto-accepted.
   */
  centerFallback?: boolean;
  /** Keep the crops for the review UI or the eval report. */
  keepImages?: boolean;
  /** Detections already made for this frame (live mode detects every frame anyway). */
  detections?: CardDetection[];
  /** Long side of the copy detection works on (see detect.ts); 640 when not given. */
  detectSize?: number;
  clock?: () => number;
}

export type Decision = 'accept' | 'review' | 'retake' | 'no-card';

export interface TitleReading {
  text: string;
  ocrConfidence: number;
  /** True when the card was read upside down and turned. */
  rotated: boolean;
  inverted: boolean;
  /**
   * Which rendering read best: 1 binarized, 2 contrast-stretched grey, 3 strict
   * threshold; the rescue readings 4 (the cleaned line) and 5 (the cleaned wide band); 6 the
   * wide band, for a line whose first letter the usual band cut off.
   */
  rendering: number;
  /** The title was warped straight from the frame, which held more detail than the rectified card. */
  fromFrame: boolean;
  crop?: GrayImage;
}

export interface Recognition {
  decision: Decision;
  detection: CardDetection | null;
  quality: QualityReport | null;
  title: TitleReading | null;
  /** Card names, best first, at most five: from the printings when they were identified, else from the title. */
  names: string[];
  /** The title reading's own name candidates, best first. */
  titleCandidates: NameCandidate[];
  /** Exact printings, best first, at most five. Empty without printing sources. */
  printings: PrintingCandidate[];
  /** 0–1, that names[0] is right. */
  nameConfidence: number;
  /** 0–1, that printings[0] is right (names[0] without printing sources). Auto-accept goes by this. */
  confidence: number;
  /** What the collector line said, when it was read. */
  collector: CollectorReading | null;
  /** Milliseconds per stage. */
  timings: Record<string, number>;
  /** The rectified card, upright, when keepImages is set. */
  card?: RgbaImage;
  /** The collector line crops that were read, when keepImages is set. */
  collectorCrops?: GrayImage[];
  /** The card's outline was a guess at the card in the middle of the photo (see centerFallback). */
  guessedOutline: boolean;
  /** With a set lock: the best name has no printing in the locked sets. */
  outsideLock: boolean;
  /**
   * The paths recognition took, for the test log: `title:rendering-N`,
   * `title:from-frame`, `title:upside-down`, `outline:N` (a later detection),
   * `outline:fallback`, `center-guess`, and identify.ts's own (`deglared`,
   * `hash-search`, `collector:skipped`, `collector:digits`, `collector:lookup`…).
   */
  trace: string[];
}

const EMPTY = { names: [], titleCandidates: [], printings: [], nameConfidence: 0, confidence: 0, collector: null, guessedOutline: false, outsideLock: false, trace: [] };

/**
 * Reads the title, trying the crop's alternative renderings while the reading
 * is still poor. Upside-down attempts get fewer: they are rarely needed.
 */
async function readTitle(card: RgbaImage, options: RecognizeOptions, rotated: boolean, enough: number, sure: number, source: TitleSource | null) {
  const crop = source
    ? cropTitleFromFrame(source.frame, rotated ? source.turned : source.upright, options.regions.title, source.scale)
    : cropTitle(card, options.regions.title);
  const renderings = [crop.image, ...crop.alternatives.slice(0, rotated ? 1 : 2)];
  let best: { line: OcrLine; match: TitleMatch; image: GrayImage; rendering: number } | null = null;
  for (const [index, image] of renderings.entries()) {
    const line = await options.ocr.readLine(image, { characters: options.regions.title.characters });
    const match = matchTitle(options.names, line.text, 5);
    if (!best || (match.confidence >= SWITCH_FLOOR && match.confidence > best.match.confidence)) best = { line, match, image, rendering: index + 1 };
    if (best.match.confidence >= enough) break;
  }
  // Not sure enough to add the card: the same line from the wider band, which keeps a first letter
  // the usual band cut off. Round 9 lost 14 of 94 first letters this way ("Jnexplored Territory",
  // "ionstable Odo"), several reading 0.85–0.89, where the rescues below never ran. Ink at the
  // band's edge can't tell a cut letter from the title bar's own outline, so it is read whenever
  // the reading is unsure. It counts when it reads the same name more surely, or another name as
  // surely as a rescue reading must (a wider band can catch frame junk). A short name is held to
  // the rescue's bar either way: junk read twice is still junk.
  if (crop.widened && best!.match.confidence < sure) {
    const image = crop.widened();
    const line = await options.ocr.readLine(image, { characters: options.regions.title.characters });
    const match = matchTitle(options.names, line.text, 5);
    const name = match.candidates[0]?.name;
    const sameName = name !== undefined && name === best!.match.candidates[0]?.name && !shortMatch(match);
    if (match.confidence > best!.match.confidence && (sameName ? match.confidence >= SWITCH_FLOOR : rescueSure(match))) best = { line, match, image, rendering: WIDENED_RENDERING };
  }
  // Still poor: the cleaned line, then the cleaned wide band. Only a sure reading of them counts,
  // since an unreadable title cleaned down to a few marks can spell a short real name.
  for (const [index, rescue] of (best!.match.confidence < enough ? crop.rescue : []).entries()) {
    const image = rescue();
    const line = await options.ocr.readLine(image, { characters: options.regions.title.characters });
    const match = matchTitle(options.names, line.text, 5);
    if (rescueSure(match) && match.confidence > best!.match.confidence) best = { line, match, image, rendering: RESCUE_RENDERING + index };
    if (best!.match.confidence >= enough) break;
  }
  const title: TitleReading = {
    text: best!.line.text,
    ocrConfidence: best!.line.confidence,
    rotated,
    inverted: crop.inverted,
    rendering: best!.rendering,
    fromFrame: source !== null,
    ...(options.keepImages ? { crop: best!.image } : {}),
  };
  return { title, match: best!.match, card };
}

export const detectOptions = (regions: CardRegions, workingSize?: number) => ({
  aspect: regions.size.width / regions.size.height,
  border: regions.border,
  ...(regions.lightBorder ? { lightBorder: true } : {}),
  ...(workingSize ? { workingSize } : {}),
});

const MAX_CANDIDATES = 2;
/**
 * Below this name confidence, the other outline that was read is identified
 * too: when neither title reads, the first outline may be a card-shaped patch
 * of background around the card, and only the artwork can tell.
 */
const OUTLINE_FALLBACK_BELOW = 0.5;
/** A guessed outline (see centerFallback) is kept only when it names a card at least this surely. */
const CENTER_MIN_NAME = 0.5;

/**
 * The card the photo is centred on, as a detection: rectangles from the edges
 * around the middle, the one whose artwork best matches the index, refined
 * once. Without fingerprints, the strongest edges' rectangle.
 */
async function centerGuess(frame: RgbaImage, options: RecognizeOptions, lap: (stage: string) => void): Promise<CardDetection | null> {
  const { regions } = options;
  const search = centerCardSearch(frame, regions.size.width / regions.size.height);
  let box = search.boxes[0];
  if (box && options.printings) {
    const pick = async (boxes: readonly Box4[], current: { box: Box4; distance: number } | null) => {
      const distances = await nearestArt(frame, boxes, regions, options.printings!.catalog);
      if (!distances) return current;
      let best = current;
      boxes.forEach((candidate, i) => {
        if (!best || distances[i]! < best.distance) best = { box: candidate, distance: distances[i]! };
      });
      return best;
    };
    const first = await pick(search.boxes, null);
    const refined = first ? await pick(refineBox(search, first.box), first) : null;
    box = refined?.box ?? box;
  }
  lap('center');
  if (!box) return null;
  const [x0, y0, x1, y1] = box;
  return {
    corners: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
    score: 0,
    edgeSupport: 0,
    aspect: (x1 - x0) / (y1 - y0),
    areaFraction: ((x1 - x0) * (y1 - y0)) / (frame.width * frame.height),
    tilt: 0,
  };
}

/** The rendering number of the first rescue reading (see TitleReading.rendering). */
const RESCUE_RENDERING = 4;
/** The rendering number of the wider band's reading of a line cut off at its left edge. */
const WIDENED_RENDERING = 6;
/** A rescue reading of the title (see TitleCrop.rescue) counts only at this confidence… */
const RESCUE_SURE = 0.75;
/** …or this one, for a name of fewer than RESCUE_SHORT_NAME letters, which junk can spell by chance. */
const RESCUE_SURE_SHORT = 0.9;
const RESCUE_SHORT_NAME = 5;
/**
 * Whether the best name of a reading is short: what matched, that is (a
 * face, or a name printed in place of the card's own), since junk spells
 * "Ile" (printed on a French Island) or "Far" (of Far // Away) as easily as "Ow".
 */
const shortMatch = (match: TitleMatch) => {
  const best = match.candidates[0];
  return (best?.matchedFace ?? best?.name ?? '').replace(/[^\p{L}]/gu, '').length < RESCUE_SHORT_NAME;
};
const rescueSure = (match: TitleMatch) => match.confidence >= (shortMatch(match) ? RESCUE_SURE_SHORT : RESCUE_SURE);

/** Read the title from the frame itself once it holds this much more detail than the rectified card. */
const FRAME_TITLE_MIN_DETAIL = 1.25;

/** Where to read the title when the photo has more detail than the rectified card. */
interface TitleSource {
  frame: RgbaImage;
  upright: CardMapping;
  turned: CardMapping;
  scale: number;
}

function titleSource(frame: RgbaImage, detection: CardDetection, regions: CardRegions): TitleSource | null {
  const upright = cornersMapping(detection.corners, regions.size);
  const [a, b, c, d] = detection.corners;
  const turned = cornersMapping([c, d, a, b], regions.size);
  if (!upright || !turned) return null;
  // Frame pixels per card pixel along the title band, at its narrower end (the far edge of a tilted card).
  const { search } = regions.title;
  const detailAt = (mapping: CardMapping) => {
    const band = boxCorners(mapping, search);
    return Math.min(distance(band[0], band[1]), distance(band[3], band[2])) / search.width;
  };
  const detail = Math.min(detailAt(upright), detailAt(turned));
  if (detail < FRAME_TITLE_MIN_DETAIL) return null;
  return { frame, upright, turned, scale: Math.min(detail, MAX_TITLE_DETAIL) };
}
/**
 * A fallback (the card turned over, or the next quad) replaces the first try
 * only if it reads well. Two poor readings are both junk, and the first try is
 * the likelier card.
 */
const SWITCH_FLOOR = 0.5;

/** Rectifies one detected quad, checks it, and reads its title (turning it over if that reads better). */
async function readCandidate(
  frame: RgbaImage,
  detection: CardDetection,
  options: RecognizeOptions,
  decision: DecisionThresholds,
  lap: (stage: string) => void,
) {
  const upright = warpQuad(frame, detection.corners, options.regions.size);
  lap('rectify');
  const quality = assessQuality({
    frame,
    corners: detection.corners,
    card: upright,
    titleBox: options.regions.title.search,
    thresholds: options.quality ?? DEFAULT_QUALITY,
  });
  lap('quality');
  if (!quality.ok && !options.readDespiteQuality) return { detection, quality, read: null, score: -1 };

  // Corners are ordered assuming the card is the right way up; if the title
  // doesn't read well, it may be upside down.
  const source = titleSource(frame, detection, options.regions);
  let read = await readTitle(upright, options, false, decision.retryRotated, decision.autoAccept, source);
  if (read.match.confidence < decision.retryRotated) {
    const turned = await readTitle(rotateRgba180(upright), options, true, decision.retryRotated, decision.autoAccept, source);
    if (turned.match.confidence >= SWITCH_FLOOR && turned.match.confidence > read.match.confidence) read = turned;
  }
  lap('ocr');
  return { detection, quality, read, score: read.match.confidence };
}

/** A card inferred around a piece of it must have artwork at most this far from some card in the index (identify's GLOBAL_MAX_DISTANCE). */
const PIECE_ART = 26;
/** Below this name confidence, the outline may be a piece of the card (see aroundPiece). */
const PIECE_BELOW = 0.75;
/** Cards inferred around a piece that are read, nearest art first. */
const PIECE_READS = 2;
/** How far an outline's shape may be from a piece's, as the log of the ratio of their aspects (perspective). */
const PIECE_SHAPE = 0.35;
/** A card inferred around a piece must be at least this much inside the frame. */
const PIECE_IN_FRAME = 0.85;

/** Share of a quad inside the frame, from a grid of points over it. */
function shareInFrame(corners: readonly Point[], frame: { width: number; height: number }): number {
  const toFrame = homography(
    [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
    corners,
  );
  if (!toFrame) return 0;
  let inside = 0;
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const p = applyHomography(toFrame, (i + 0.5) / 8, (j + 0.5) / 8);
      if (p.x >= 0 && p.y >= 0 && p.x < frame.width && p.y < frame.height) inside++;
    }
  }
  return inside / 64;
}

/**
 * The cards an outline could be a piece of (CardRegions.pieces): for each
 * piece, each way round the outline fits its shape, the card around it, kept
 * when it lies mostly inside the frame. Its corners come out in the card's
 * own reading order, either way up.
 */
export function cardsAroundPiece(frame: RgbaImage, detection: CardDetection, regions: CardRegions): { id: string; detection: CardDetection }[] {
  const { width, height } = regions.size;
  const found: { id: string; detection: CardDetection }[] = [];
  for (const piece of regions.pieces ?? []) {
    const { x, y, width: w, height: h } = piece.box;
    const box = [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ];
    for (let turn = 0; turn < 4; turn++) {
      const corners = [0, 1, 2, 3].map((i) => detection.corners[(i + turn) % 4]!);
      const top = distance(corners[0]!, corners[1]!) + distance(corners[3]!, corners[2]!);
      const side = distance(corners[0]!, corners[3]!) + distance(corners[1]!, corners[2]!);
      if (Math.abs(Math.log(top / side / (w / h))) > PIECE_SHAPE) continue;
      const toFrame = homography(box, corners);
      if (!toFrame) continue;
      const card = [
        applyHomography(toFrame, 0, 0),
        applyHomography(toFrame, width, 0),
        applyHomography(toFrame, width, height),
        applyHomography(toFrame, 0, height),
      ] as CardDetection['corners'];
      if (shareInFrame(card, frame) < PIECE_IN_FRAME) continue;
      found.push({ id: piece.id, detection: { ...detection, corners: card, areaFraction: polygonArea(card) / (frame.width * frame.height) } });
    }
  }
  return found;
}

export async function recognizeFrame(frame: RgbaImage, options: RecognizeOptions): Promise<Recognition> {
  const clock = options.clock ?? (() => performance.now());
  const decision = options.decision ?? DEFAULT_DECISION;
  // Per stage, summed over every candidate tried.
  const timings: Record<string, number> = {};
  let mark = clock();
  const lap = (stage: string) => {
    const now = clock();
    timings[stage] = (timings[stage] ?? 0) + now - mark;
    mark = now;
  };

  let detections = options.detections ?? detectCards(frame, detectOptions(options.regions, options.detectSize));
  lap('detect');
  let guessed = false;
  const nothingFound = detections.length === 0;
  if (nothingFound) {
    const guess = options.centerFallback ? await centerGuess(frame, options, lap) : null;
    if (!guess) return { decision: 'no-card', detection: null, quality: null, title: null, ...EMPTY, timings };
    detections = [guess];
    guessed = true;
  }

  // The first candidate is almost always the card. When its title doesn't read, the next one
  // (a card inside a card-shaped patch of background, say) gets one try.
  type Attempt = Awaited<ReturnType<typeof readCandidate>>;
  const attempts: Attempt[] = [];
  let best: Attempt | null = null;
  for (const detection of detections.slice(0, MAX_CANDIDATES)) {
    const attempt = await readCandidate(frame, detection, options, decision, lap);
    attempts.push(attempt);
    if (!best || (attempt.score >= SWITCH_FLOOR && attempt.score > best.score)) best = attempt;
    if (best.score >= decision.retryRotated || !attempt.read) break;
  }
  /** Names and printings for one read outline. */
  const conclude = async (attempt: Attempt & { read: NonNullable<Attempt['read']> }) => {
    const { detection, quality } = attempt;
    const { title, match, card } = attempt.read;
    const titleCandidates = match.candidates;
    let names = titleCandidates.map((candidate) => candidate.name);
    let nameConfidence = match.confidence;
    let confidence = match.confidence;
    let printings: PrintingCandidate[] = [];
    let collector: CollectorReading | null = null;
    let collectorCrops: GrayImage[] | undefined;
    let outsideLock = false;
    const trace: string[] = [];
    let upright = card;
    if (options.printings) {
      const corners = title.rotated ? ([detection.corners[2], detection.corners[3], detection.corners[0], detection.corners[1]] as const) : detection.corners;
      const found = await identifyPrinting({
        frame,
        corners: [...corners] as CardDetection['corners'],
        orientationKnown: match.confidence >= SWITCH_FLOOR,
        title: match,
        ...options.printings,
        ocr: options.ocr,
        keepImages: options.keepImages,
        lap,
        trace,
      });
      printings = found.candidates;
      collector = found.collector;
      collectorCrops = found.collectorCrops;
      outsideLock = found.outsideLock;
      if (printings.length > 0) {
        names = [...new Set([...printings.map((candidate) => candidate.printing.name), ...names])].slice(0, 5);
        nameConfidence = found.nameConfidence;
        confidence = found.confidence;
        // The fingerprints found the card the other way up from the title's guess.
        if (found.turned && options.keepImages) upright = rotateRgba180(card);
      }
    }
    return { detection, quality, title, titleCandidates, names, nameConfidence, confidence, printings, collector, collectorCrops, upright, outsideLock, trace };
  };

  /**
   * The card around a piece of it (CardRegions.pieces): an outline whose read
   * names nothing may be the card's text box or lower part, its own edge lost
   * (art to the edge, a dark border in a dark box). Each card it could be part
   * of, mostly in the frame, whose artwork matches the index, is read; the
   * best that names a card is kept. Never auto-accepted, like a centre guess.
   */
  const aroundPiece = async (detection: CardDetection) => {
    if (!options.printings) return null;
    const cards = cardsAroundPiece(frame, detection, options.regions);
    if (cards.length === 0) return null;
    const distances = await nearestArtOfCards(
      frame,
      cards.map((card) => card.detection.corners),
      options.regions,
      options.printings.catalog,
    );
    lap('pieces');
    if (!distances) return null;
    const ranked = cards
      .map((card, i) => ({ ...card, distance: distances[i]! }))
      .filter((card) => card.distance <= PIECE_ART)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, PIECE_READS);
    let found: Awaited<ReturnType<typeof conclude>> | null = null;
    for (const card of ranked) {
      const attempt = await readCandidate(frame, card.detection, options, decision, lap);
      if (!attempt.read) continue;
      const read = await conclude(attempt as Attempt & { read: NonNullable<Attempt['read']> });
      if (read.nameConfidence >= CENTER_MIN_NAME && (!found || read.confidence > found.confidence)) found = { ...read, trace: [...read.trace, `piece:${card.id}`] };
    }
    return found;
  };

  let fromPiece = false;
  let chosen: Awaited<ReturnType<typeof conclude>>;
  if (best!.read) {
    chosen = await conclude(best as Attempt & { read: NonNullable<Attempt['read']> });
  } else {
    const around = await aroundPiece(best!.detection);
    if (!around) return { decision: 'retake', detection: best!.detection, quality: best!.quality, title: null, ...EMPTY, timings };
    chosen = around;
    fromPiece = true;
  }
  // Neither title read and the chosen outline's artwork matches nothing: the card may be the other outline.
  if (options.printings && chosen.nameConfidence < OUTLINE_FALLBACK_BELOW) {
    for (const other of attempts) {
      if (other === best || !other.read) continue;
      const alternative = await conclude(other as Attempt & { read: NonNullable<Attempt['read']> });
      if (alternative.confidence > chosen.confidence) chosen = { ...alternative, trace: [...alternative.trace, 'outline:fallback'] };
    }
  }
  // Still no sure name: the outline may be a piece of the card (its text box, the part below its
  // art). A text box's own words can make a name at 0.5–0.6, so this looks a little higher.
  if (!fromPiece && !guessed && options.printings && chosen.nameConfidence < PIECE_BELOW) {
    const around = await aroundPiece(chosen.detection);
    if (around && around.confidence > chosen.confidence) {
      chosen = around;
      fromPiece = true;
    }
  }
  // Still no name from what detection found: the card may be one with no outline of its own.
  if (!fromPiece && !guessed && options.centerFallback && options.printings && chosen.nameConfidence < OUTLINE_FALLBACK_BELOW) {
    const guess = await centerGuess(frame, options, lap);
    const attempt = guess ? await readCandidate(frame, guess, options, decision, lap) : null;
    if (attempt?.read) {
      const alternative = await conclude(attempt as Attempt & { read: NonNullable<Attempt['read']> });
      if (alternative.nameConfidence >= CENTER_MIN_NAME && alternative.confidence > chosen.confidence) {
        chosen = alternative;
        guessed = true;
      }
    }
  }
  // When detection found nothing, a guess is only worth showing if it names a card.
  if (nothingFound && chosen.nameConfidence < CENTER_MIN_NAME) {
    return { decision: 'no-card', detection: null, quality: null, title: null, ...EMPTY, timings };
  }
  const { detection, quality, title, titleCandidates, names, nameConfidence, confidence, printings, collector, collectorCrops, upright, outsideLock } = chosen;
  const outlineIndex = detections.indexOf(detection);
  const trace = [
    `title:rendering-${title.rendering}`,
    ...(title.fromFrame ? ['title:from-frame'] : []),
    ...(title.rotated ? ['title:upside-down'] : []),
    ...(outlineIndex > 0 ? [`outline:${outlineIndex + 1}`] : []),
    ...(guessed ? ['center-guess'] : []),
    ...chosen.trace,
  ];

  const verdict: Decision = names.length > 0 && confidence >= decision.autoAccept && quality.ok && !guessed && !fromPiece && !outsideLock ? 'accept' : 'review';
  return {
    decision: verdict,
    detection,
    quality,
    title,
    names,
    titleCandidates,
    printings,
    nameConfidence,
    confidence,
    collector,
    timings,
    guessedOutline: guessed || fromPiece,
    outsideLock,
    trace,
    ...(options.keepImages ? { card: upright, ...(collectorCrops ? { collectorCrops } : {}) } : {}),
  };
}

/** Every card read from a photo of one or several (see recognizeCards). */
export interface CardsRecognition {
  /** One per card found, in reading order (rows from the top). */
  cards: (Recognition & { partial: boolean })[];
  /** True when several cards were found; false when the photo was read as one card, exactly as recognizeFrame reads it. */
  multi: boolean;
  timings: Record<string, number>;
}

/**
 * A photo that may hold several cards (a binder page, a table spread): each
 * card found (vision/multiCard.ts) read on its own, as recognizeFrame reads
 * one outline. A photo with one card, or none found, is read by
 * recognizeFrame itself, so its result is what it always was. A card cut off
 * by the photo's edge is never auto-accepted.
 */
export async function recognizeCards(frame: RgbaImage, options: RecognizeOptions): Promise<CardsRecognition> {
  const clock = options.clock ?? (() => performance.now());
  const started = clock();
  const found = findCards(frame, detectOptions(options.regions));
  const find = clock() - started;
  if (found.length < 2) {
    const single = await recognizeFrame(frame, options);
    // `find` last: the readout's familiar stages (detect, rectify, ocr…) come first.
    return { cards: single.decision === 'no-card' ? [] : [{ ...single, partial: false }], multi: false, timings: { ...single.timings, find } };
  }
  const timings: Record<string, number> = {};
  const cards: CardsRecognition['cards'] = [];
  for (const card of found) {
    const read = await recognizeFrame(frame, { ...options, detections: [card.detection], centerFallback: false });
    for (const [stage, ms] of Object.entries(read.timings)) timings[stage] = (timings[stage] ?? 0) + ms;
    const partial = card.visible < 1;
    cards.push({ ...read, decision: partial && read.decision === 'accept' ? 'review' : read.decision, partial });
  }
  // Pieces of one card can look like cards (an art box has a card's shape, a split card's halves
  // each have a title): unless two or more outlines surely name different cards, the photo is one
  // card, read as recognizeFrame reads it.
  const named = new Set(cards.filter((card) => card.nameConfidence >= MULTI_NAMED && (card.names[0]?.length ?? 0) > 3).map((card) => card.names[0]));
  if (named.size < 2) {
    const single = await recognizeFrame(frame, options);
    for (const [stage, ms] of Object.entries(single.timings)) timings[stage] = (timings[stage] ?? 0) + ms;
    return { cards: single.decision === 'no-card' ? [] : [{ ...single, partial: false }], multi: false, timings: { ...timings, find } };
  }
  return { cards, multi: true, timings: { ...timings, find } };
}

/** A read that names a card at least this surely counts towards a photo being several cards. */
const MULTI_NAMED = 0.7;
