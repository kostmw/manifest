/**
 * Pokémon collector lines, at the card's bottom left (bottom right before
 * Sword & Shield):
 *
 *   G SVI EN 063/198        Scarlet & Violet on (English): regulation mark, set code, language, number/size
 *   D 136/189               Sword & Shield: the set is a symbol, not text
 *   SV1S 063/078            Japanese and Korean cards print their set's code
 *   TG01/TG30, GG44/GG70    Trainer Gallery and Galarian Gallery subsets
 *   SWSH284, SVP EN 085     promos
 *
 * Numbers are keyed as the shared collector index keys them (collectorIndex.ts):
 * their first run of digits without leading zeros, so "TG01" is "1" there.
 * A first pass, before any Pokémon eval set exists: tuning it is the next step.
 */
import type { CollectorMatch, CollectorReading } from '../adapter';
import { collectorNumberCore } from '../collectorIndex';
import type { Printing } from '../types';

const LANGUAGES: Readonly<Record<string, string>> = { EN: 'en', JP: 'ja', JA: 'ja', KO: 'ko', KR: 'ko' };

/**
 * "063/198", "TG01/TG30", "SV107/SV122", with OCR's spaces around the slash.
 * The number may come glued to what OCR made of the set code's box ("608974/197").
 */
const NUMBER_AND_SIZE = /([A-Z]{0,4})(\d{1,3})\s?\/\s?([A-Z]{0,4})(\d{1,3})\b/;
/**
 * The italic digits misread most (measured on the Pokémon eval set): a
 * padded number's leading 0 as 9 or 6 ("974/197" for 074/197), and a 1 as a 7
 * ("045/759" for 045/159). No set holds 300 cards, and secret rares number at
 * most about twice the set's size, so a number or size past that is taken to
 * have lost its first digit that way.
 */
const MAX_SET_SIZE = 300;
const RARE_SPAN = 2;

/** Promo numbers without a set size. */
const PROMO_NUMBER = /\b(SWSH|SM|XY|BW|DP|HGSS|SVP|MEP)\s?(\d{1,3})\b/;
/**
 * A set code as printed: two to four capitals and digits, a capital first,
 * perhaps with a lower-case letter after (Japanese "SV2a", "S12a"). Case is
 * kept from the OCR text, so the illustrator's name ("Illus. Arita") above it
 * doesn't pass for one.
 */
const SET_CODE = /^[A-Z][A-Z0-9]{1,3}[a-z]?$/;
/** Japanese and Korean cards print their code in lower case from Sword & Shield on: "s12a", "sv4K", "sv1V". */
const ASIAN_SET_CODE = /^(?:sv|s|sm|m)\d{1,2}[a-zA-Z]?$/i;

export function parsePokemonCollectorLine(lines: readonly string[]): CollectorReading | null {
  const text = lines.join(' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const upper = text.toUpperCase();

  let numbers: string[] = [];
  let total: string | undefined;
  let looseNumbers = false;
  let numberText = '';
  const withSize = NUMBER_AND_SIZE.exec(upper);
  const promo = withSize ? null : PROMO_NUMBER.exec(upper);
  if (withSize) {
    const number = withSize[2]!;
    let size = withSize[4]!;
    if (Number(size) > MAX_SET_SIZE && size.length === 3 && size[0] === '7') size = `1${size.slice(1)}`;
    numbers = [String(Number(number))];
    if (number.length === 3 && Number(size) >= 20 && Number(number) > Number(size) * RARE_SPAN) numbers.push(String(Number(number.slice(1))));
    total = String(Number(size));
    numberText = withSize[0];
  } else if (promo) {
    numbers = [String(Number(promo[2]))];
    numberText = promo[0];
  } else {
    const loose = /\b\d{2,3}\b/.exec(upper);
    if (loose) {
      numbers = [String(Number(loose[0]))];
      looseNumbers = true;
      numberText = loose[0];
    }
  }

  let lang: string | undefined;
  const sets: string[] = [];
  if (promo && promo[1] === 'SVP') sets.push('SVP');
  // Words before the number: the regulation mark is one letter, so it never passes for a code, and
  // what follows the number is the rarity ("RR", "SAR"), never the set.
  const at = numberText ? text.toUpperCase().indexOf(numberText) : -1;
  for (const word of (at >= 0 ? text.slice(0, at) : text).split(/[^A-Za-z0-9]+/)) {
    const code = word.toUpperCase();
    if (LANGUAGES[code]) {
      lang ??= LANGUAGES[code];
      continue;
    }
    if ((SET_CODE.test(word) || ASIAN_SET_CODE.test(word)) && !sets.includes(code)) sets.push(code);
  }

  if (numbers.length === 0 && sets.length === 0) return null;
  return {
    numbers,
    sets,
    ...(looseNumbers ? { looseNumbers } : {}),
    ...(total ? { total } : {}),
    ...(lang ? { lang } : {}),
    text,
  };
}

/**
 * How a reading fits a printing: the same weights as Magic's (mtg/collector.ts).
 * The set size after the slash stands in for an unread set code: a code
 * printed white on a dark box often doesn't read, and Sword & Shield cards
 * print a symbol instead. A size that differs counts for nothing, since its
 * digits are as easily misread as the number's.
 */
export function matchPokemonCollector(
  reading: CollectorReading,
  printing: Pick<Printing, 'set' | 'number'> & Partial<Pick<Printing, 'attrs'>>,
): CollectorMatch {
  const core = collectorNumberCore(printing.number);
  const number: CollectorMatch['number'] =
    reading.numbers.length === 0 || core === null ? 'unread' : reading.numbers.includes(core) ? 'exact' : 'conflict';

  const sets = [...reading.sets, ...(reading.looseSets ?? [])];
  const total = printing.attrs?.total;
  const sizeFits = reading.total !== undefined && total !== undefined && reading.total === String(total);
  const set: CollectorMatch['set'] = sets.includes(printing.set.toUpperCase())
    ? 'exact'
    : sizeFits
      ? 'close'
      : sets.length === 0
        ? 'unread'
        : 'conflict';

  const numberScore: Record<CollectorMatch['number'], number> = reading.looseNumbers
    ? { exact: 0.5, close: 0.25, conflict: -0.2, unread: 0 }
    : { exact: 1, close: 0.5, conflict: -0.6, unread: 0 };
  const setScore: Record<CollectorMatch['set'], number> = { exact: 0.6, close: 0.35, conflict: -0.3, unread: 0 };
  return { number, set, score: numberScore[number] + setScore[set] };
}

/** Black Star promos are rarer in a collection than the set printings they share art with. */
export function pokemonPrintingPrior(printing: Pick<Printing, 'set' | 'number'>): number {
  if (/^(svp|mep|swshp|smp|xyp|bwp|dpp|hgssp|np|wp|pr-.*)$/.test(printing.set)) return -0.1;
  return 0;
}
