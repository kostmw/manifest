/**
 * The recognition eval: runs the same pipeline as the app on labelled photos
 * and reports accuracy, auto-accept precision, review rate and latency, by
 * hard-case tag, with an HTML failure gallery.
 *
 *   npm run eval                       # real scans (if any) + synthetic set
 *   npm run eval -- --only real        # just the owner's photos
 *   npm run eval -- --limit 50 --tag dfc
 *   npm run eval -- --regenerate       # rebuild the synthetic set
 *   npm run eval -- --ocr-model dir    # compare another eng.traineddata.gz
 *   npm run eval -- --names-only       # stop at the name, as M2 did (a baseline)
 *   npm run eval -- --set hires        # the sharper synthetic set (modern cards at 2× resolution)
 *   npm run eval -- --lock true-set    # every card scanned into a batch locked to its own set (M4's set lock)
 *   npm run eval -- --lock other-set   # …or to a set it isn't from: nothing may be auto-accepted
 *   npm run eval -- --game pokemon     # Pokémon cards rendered from TCGdex's pictures (standard and phone sets)
 *   npm run eval -- --game yugioh      # Yu-Gi-Oh! cards rendered from Yugipedia's scans of real ones (standard and phone sets)
 *   npm run eval -- --game pokemon --lang own  # …each scanned into a batch of its own language (Japanese in Japanese)
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Catalog } from '../../app/src/games/catalog';
import { getGame, isGameId } from '../../app/src/games/registry';
import type { NameDictionary, Printing } from '../../app/src/games/types';
import { FINGERPRINT_VERSION } from '../../app/src/recognize/fingerprint';
import { NameIndex } from '../../app/src/recognize/nameSearch';
import { DEFAULT_DECISION, recognizeCards, recognizeFrame, type Recognition, type RecognizeOptions } from '../../app/src/recognize/pipeline';
import { createTesseractEngine } from '../../app/src/recognize/tesseract';
import { grayToRgba, shrinkRgba } from '../../app/src/vision/image';
import { latestBulkFile, realScanFixtures, SYNTHETIC_VARIANTS, syntheticFixtures, type Fixture, type SyntheticVariant } from './fixtures';
import { framesById, withFrame } from './frames';
import { readImage, writeJpeg } from './imageIo';
import { fileIndexSource } from './indexSource';
import {
  computeMetrics,
  formatMetricsRow,
  isCorrect,
  isGoalCondition,
  isPrintingTwin,
  METRICS_HEADER,
  metricsByTag,
  quadError,
  quantile,
  signalStats,
  thresholdSweep,
  type EvalOutcome,
  type Metrics,
} from './metrics';
import { renderReport, type GalleryItem } from './report';

const { values } = parseArgs({
  options: {
    only: { type: 'string', default: 'all' },
    limit: { type: 'string' },
    tag: { type: 'string' },
    regenerate: { type: 'boolean', default: false },
    'names-only': { type: 'boolean', default: false },
    set: { type: 'string', default: 'standard' },
    lock: { type: 'string', default: 'none' },
    // Long side of the copy detection works on; live mode's per-frame size can be compared this way.
    'detect-size': { type: 'string' },
    data: { type: 'string', default: 'data' },
    cache: { type: 'string', default: '.cache/eval' },
    out: { type: 'string', default: '.cache/eval/report' },
    // The model the app ships; see vendor/tessdata_fast/README.md.
    'ocr-model': { type: 'string', default: 'vendor/tessdata_fast' },
    // `cards`: read each photo as the app does from M5 on (recognizeCards: several cards when it finds them).
    reader: { type: 'string', default: 'frame' },
    game: { type: 'string', default: 'mtg' },
    // The batch's language, as the app passes it (games with a printing per language use it):
    // a language code, or `own` for each card scanned into a batch of its own printing's language.
    lang: { type: 'string', default: 'en' },
  },
});
if (!isGameId(values.game!)) throw new Error(`--game must be a game id, not ${values.game}`);
const gameId = values.game;
const game = getGame(gameId);

const log = (message: string) => console.log(message);
const dataDir = values.data!;
const namesPath = join(dataDir, `names.${gameId}.json`);
if (!existsSync(namesPath)) {
  console.error(`No ${game.displayName} index at ${dataDir}. Run npm run index:build first.`);
  process.exit(1);
}

let fixtures: Fixture[] = [];
if (values.only !== 'synthetic') fixtures.push(...(await realScanFixtures(dataDir, gameId)));
if (values.only !== 'real') {
  if (!(SYNTHETIC_VARIANTS as readonly string[]).includes(values.set!)) throw new Error(`--set must be one of ${SYNTHETIC_VARIANTS.join(', ')}`);
  fixtures.push(
    ...(await syntheticFixtures({ cacheDir: values.cache!, regenerate: values.regenerate!, log, variant: values.set as SyntheticVariant, game: gameId })),
  );
}
// Every Magic card's frame (frame:borderless, frame:extended-art…), so each report breaks down by it.
if (gameId === 'mtg') {
  const bulk = latestBulkFile();
  const frames = bulk ? await framesById(bulk, values.cache!) : null;
  fixtures = fixtures.map((fixture) => ({ ...fixture, tags: withFrame(fixture.tags, fixture.expectedId, frames) }));
}
if (values.tag) fixtures = fixtures.filter((fixture) => fixture.tags.includes(values.tag!));
if (values.limit) fixtures = fixtures.slice(0, Number(values.limit));
if (fixtures.length === 0) {
  console.error('No fixtures to evaluate.');
  process.exit(1);
}

const dictionary = JSON.parse(await readFile(namesPath, 'utf8')) as NameDictionary;
const names = new NameIndex(dictionary);
names.shortlist('warm up', 1);
// One unpacked cache per model, or Tesseract would reuse whichever model it saw first.
const modelDir = resolve(values['ocr-model']!);
const modelCache = resolve(values.cache!, 'tesseract', basename(modelDir));
await mkdir(modelCache, { recursive: true });
const ocr = await createTesseractEngine({ langPath: modelDir, cachePath: modelCache });

const catalog = new Catalog(fileIndexSource(dataDir, gameId), FINGERPRINT_VERSION);
const printingSources = values['names-only']
  ? undefined
  : { game, catalog, collectors: await catalog.collectors(dictionary) };
if (printingSources && !(await catalog.hasFingerprints())) log('Note: this index has no fingerprints, so printings are found by text alone.');
if (!['none', 'true-set', 'other-set'].includes(values.lock!)) throw new Error('--lock must be none, true-set or other-set');
if (values.lock !== 'none' && !printingSources) throw new Error('--lock needs printings: drop --names-only');

/** The batch's set lock for a card, as --lock asks: its own set, or one it isn't from. */
async function lockFor(fixture: Fixture): Promise<string[] | undefined> {
  if (values.lock === 'none') return undefined;
  const expected = await expectedPrinting(fixture);
  if (!expected) return undefined;
  if (values.lock === 'true-set') return [expected.set];
  const printings = await catalog.printings(fixture.expectedName);
  // A modern set it isn't in (basic lands are in nearly every set, hence the long list).
  const others = { mtg: ['neo', 'dmu', 'woe', 'mkm', 'lea'], pokemon: ['svi', 'pal', 'obf', 'mew', 'par'], yugioh: ['rotd', 'blvo', 'mp22', 'ldk2', 'sbcb'] }[gameId];
  return [others.find((set) => !printings.some((entry) => entry.printing.set === set)) ?? 'zzz'];
}

/** The batch's language, as --lang asks. */
async function languageFor(fixture: Fixture): Promise<string> {
  if (values.lang !== 'own') return values.lang!;
  return (await expectedPrinting(fixture))?.lang ?? 'en';
}

/** The labelled printing, for reports and per-signal scoring. */
async function expectedPrinting(fixture: Fixture): Promise<Printing | null> {
  if (!fixture.expectedId) return null;
  const printings = await catalog.printings(fixture.expectedName);
  return printings.find((entry) => entry.printing.id === fixture.expectedId)?.printing ?? null;
}

const outDir = values.out!;
await rm(outDir, { recursive: true, force: true });
await mkdir(join(outDir, 'img'), { recursive: true });

log(`Evaluating ${fixtures.length} photos…`);
const outcomes: EvalOutcome[] = [];
if (!['frame', 'cards'].includes(values.reader!)) throw new Error('--reader must be frame or cards');
/** With --reader cards: photos read as several cards, the other cards read from them, and how many of those were auto-accepted. */
const several = { photos: [] as string[], extraCards: 0, extraAccepted: 0 };

/** The read of the labelled card among several: the one whose outline best fits its corners, else the surest. */
function pickRead(reads: readonly Recognition[], corners: Fixture['corners']): Recognition {
  const fit = (read: Recognition) => {
    if (!corners || !read.detection) return read.confidence;
    const size = Math.hypot(corners[1]!.x - corners[0]!.x, corners[1]!.y - corners[0]!.y);
    return 10 - quadError(read.detection.corners, corners) / size;
  };
  return reads.reduce((best, read) => (fit(read) > fit(best) ? read : best));
}
/** Milliseconds per stage, for every card that reached it. */
const stageTimes: Record<string, number[]> = {};
const failures: GalleryItem[] = [];
for (const [index, fixture] of fixtures.entries()) {
  const frame = await readImage(fixture.path);
  const lockSets = await lockFor(fixture);
  const language = printingSources ? await languageFor(fixture) : undefined;
  const recognizeOptions: RecognizeOptions = {
    regions: game.regions,
    names,
    ocr,
    readDespiteQuality: true,
    // The eval's photos stand for the app's photo scans, which look for a centred card when no outline is clear.
    centerFallback: true,
    keepImages: true,
    ...(values['detect-size'] ? { detectSize: Number(values['detect-size']) } : {}),
    ...(printingSources ? { printings: { ...printingSources, ...(lockSets ? { lockSets } : {}), ...(language ? { language } : {}) } } : {}),
  };
  let result: Recognition;
  if (values.reader === 'cards') {
    const read = await recognizeCards(frame, recognizeOptions);
    if (read.multi) {
      result = pickRead(read.cards, fixture.corners);
      several.photos.push(fixture.file);
      several.extraCards += read.cards.length - 1;
      several.extraAccepted += read.cards.filter((card) => card !== result && card.decision === 'accept').length;
    } else {
      result = read.cards[0] ?? (await recognizeFrame(frame, recognizeOptions));
    }
  } else {
    result = await recognizeFrame(frame, recognizeOptions);
  }
  const expected = printingSources ? await expectedPrinting(fixture) : null;
  const collectorFit = expected && result.collector ? game.matchCollector(result.collector, expected) : null;
  const outcome: EvalOutcome = {
    file: fixture.file,
    expectedName: fixture.expectedName,
    tags: fixture.tags,
    detected: result.detection !== null,
    ...(fixture.corners
      ? {
          locatedCorrectly:
            result.detection !== null &&
            quadError(result.detection.corners, fixture.corners) <
              0.03 * Math.hypot(fixture.corners[1]!.x - fixture.corners[0]!.x, fixture.corners[1]!.y - fixture.corners[0]!.y),
        }
      : {}),
    qualityOk: result.quality?.ok ?? false,
    qualityIssues: result.quality?.issues ?? [],
    ...(result.quality
      ? {
          quality: {
            sharpness: Math.round(result.quality.metrics.sharpness),
            brightness: Math.round(result.quality.metrics.brightness),
            cardGlare: Math.round(result.quality.metrics.cardGlare * 1000) / 1000,
            titleGlare: Math.round(result.quality.metrics.titleGlare * 1000) / 1000,
            cardWidth: Math.round(result.quality.metrics.cardWidth),
          },
        }
      : {}),
    decision: result.decision,
    predicted: result.names,
    confidence: result.confidence,
    ocrText: result.title?.text ?? '',
    latencyMs: Object.values(result.timings).reduce((sum, ms) => sum + ms, 0),
    ...(printingSources && fixture.expectedId
      ? {
          expectedId: fixture.expectedId,
          predictedIds: result.printings.map((candidate) => candidate.printing.id),
          nameConfidence: result.nameConfidence,
          collectorText: result.collector?.text ?? '',
          collectorNumber: collectorFit?.number ?? 'unread',
          collectorSet: collectorFit?.set ?? 'unread',
          ...(expected ? { expectedLabel: `${expected.set} ${expected.number}` } : {}),
          predictedLabels: result.printings.map((c) => `${c.printing.set} ${c.printing.number} h${c.hashDistance ?? '-'} s${c.score.toFixed(2)}`),
          topIsTwin: Boolean(expected && result.printings[0] && isPrintingTwin(result.printings[0].printing, expected)),
        }
      : {}),
  };
  outcomes.push(outcome);
  for (const [stage, ms] of Object.entries(result.timings)) (stageTimes[stage] ??= []).push(ms);

  if (!isCorrect(outcome)) {
    const stem = `img/${String(index).padStart(4, '0')}`;
    const item: GalleryItem = {
      outcome,
      candidates: result.titleCandidates.map(({ name, similarity }) => ({ name, similarity })),
      printings: result.printings.map((candidate) => ({
        id: candidate.printing.id,
        label: `${candidate.printing.name} (${candidate.printing.set.toUpperCase()} ${candidate.printing.number})`,
        score: candidate.score,
        hashDistance: candidate.hashDistance,
        collector: candidate.collector ? `${candidate.collector.number}/${candidate.collector.set}` : null,
        sources: candidate.sources,
      })),
      ...(expected ? { expectedPrinting: `${expected.set.toUpperCase()} ${expected.number}` } : {}),
    };
    const shrink = Math.max(1, Math.floor(Math.max(frame.width, frame.height) / 400));
    await writeJpeg(join(outDir, `${stem}-frame.jpg`), shrinkRgba(frame, shrink), 80);
    item.frame = `${stem}-frame.jpg`;
    if (result.card) {
      await writeJpeg(join(outDir, `${stem}-card.jpg`), shrinkRgba(result.card, 2), 85);
      item.card = `${stem}-card.jpg`;
    }
    if (result.title?.crop) {
      await writeJpeg(join(outDir, `${stem}-title.jpg`), grayToRgba(result.title.crop), 90);
      item.title = `${stem}-title.jpg`;
    }
    item.collectorCrops = [];
    for (const [i, crop] of (result.collectorCrops ?? []).slice(0, 4).entries()) {
      await writeJpeg(join(outDir, `${stem}-collector${i}.jpg`), grayToRgba(crop), 90);
      item.collectorCrops.push(`${stem}-collector${i}.jpg`);
    }
    failures.push(item);
  }
  if ((index + 1) % 25 === 0) log(`  ${index + 1}/${fixtures.length}`);
}
await ocr.dispose();

const overall: [string, Metrics][] = [
  ['all', computeMetrics(outcomes)],
  ['goal: modern+clean', computeMetrics(outcomes.filter(isGoalCondition))],
];
const real = outcomes.filter((outcome) => outcome.tags.includes('real'));
if (real.length) overall.push(['real scans', computeMetrics(real)]);
const byTag = Object.entries(metricsByTag(outcomes));

console.log(`\n${METRICS_HEADER}`);
for (const [label, metrics] of overall) console.log(formatMetricsRow(label, metrics));
console.log('');
for (const [label, metrics] of byTag) console.log(formatMetricsRow(label, metrics));

const sweep = thresholdSweep(outcomes, [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.93, 0.95, 0.97]);
console.log('\nthreshold  accepted  wrong  (wrong name)');
for (const row of sweep) {
  console.log(
    `${row.threshold.toFixed(2).padStart(9)} ${(row.acceptRate * 100).toFixed(1).padStart(8)}% ${String(row.wrong).padStart(6)} ${String(row.wrongName).padStart(6)}`,
  );
}
if (printingSources) {
  // For comparing with M2, which auto-accepted on the name alone.
  const nameSure = outcomes.filter((o) => o.qualityOk && (o.nameConfidence ?? 0) >= DEFAULT_DECISION.autoAccept);
  const wrongNames = nameSure.filter((o) => o.predicted[0] !== o.expectedName).length;
  console.log(
    `\nname sure (confidence ≥ ${DEFAULT_DECISION.autoAccept}, quality ok): ${((nameSure.length / outcomes.length) * 100).toFixed(1)}% of cards, ${wrongNames} with the wrong name`,
  );
}
console.log(
  `\nlatency by stage, p50/p95 ms (cards that reached it): ${Object.entries(stageTimes)
    .map(([stage, times]) => `${stage} ${quantile(times, 0.5).toFixed(0)}/${quantile(times, 0.95).toFixed(0)} (${times.length})`)
    .join(', ')}`,
);
const signals = signalStats(outcomes);
if (signals.cards > 0) {
  const pc = (value: number) => `${(value * 100).toFixed(1)}%`;
  console.log(
    `\ncollector line (${signals.cards} cards): something read ${pc(signals.collectorAnyRead)}, number right ${pc(signals.collectorNumberRight)}, ` +
      `set right ${pc(signals.collectorSetRight)} (+${pc(signals.collectorSetClose)} close), both right ${pc(signals.collectorBothRight)}`,
  );
}

const notes = [
  printingSources
    ? 'Auto-accepts are judged on the exact printing. A card is in the gallery when its top printing is wrong.'
    : 'Names only (--names-only): printings were not identified, as in M2.',
  gameId === 'yugioh'
    ? "Synthetic photos are rendered from Yugipedia's scans of real cards, not from the pictures the index uses. Photos of real cards are the ground truth."
    : `Synthetic photos are rendered from the same ${game.dataSource.name} pictures the index uses, so they are optimistic. Real scans are the ground truth.`,
  `Auto-accept threshold ${DEFAULT_DECISION.autoAccept}. OCR model: ${values['ocr-model']}. Latency is measured in Node on this machine, not on a phone.`,
  ...(values['detect-size'] ? [`Detection on a copy ${values['detect-size']} px on its long side (--detect-size).`] : []),
  ...(values.lock === 'true-set' ? ["Set lock (--lock true-set): each card was scanned into a batch locked to the card's own set."] : []),
  ...(values.lock === 'other-set' ? ["Set lock (--lock other-set): each card was scanned into a batch locked to a set it isn't from; none may be auto-accepted."] : []),
  ...(game.languagePrintings ? [values.lang === 'own' ? "Language (--lang own): each card was scanned into a batch of its own printing's language." : `Batch language: ${values.lang}.`] : []),
];
await writeFile(
  join(outDir, 'summary.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      overall: Object.fromEntries(overall),
      byTag: Object.fromEntries(byTag),
      sweep,
      signals,
      ...(values.reader === 'cards' ? { several } : {}),
      outcomes,
    },
    null,
    1,
  ),
);
await writeFile(
  join(outDir, 'index.html'),
  renderReport({ title: 'Manifest recognition eval', generatedAt: new Date().toISOString(), notes, overall, byTag, failures }),
);
if (values.reader === 'cards') {
  console.log(`\nRead as several cards: ${several.photos.length} photos, ${several.extraCards} other cards read from them, ${several.extraAccepted} of those auto-accepted.`);
  if (several.photos.length) console.log(`  ${several.photos.join(' ')}`);
}
console.log(`\nReport: ${join(outDir, 'index.html')}`);
