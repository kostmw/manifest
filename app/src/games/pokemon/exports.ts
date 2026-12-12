/**
 * Pokémon exports. The owner imports Pokémon lists into no site (2026-12-12),
 * so these are sensible defaults rather than formats checked against a site's
 * real export: the deck text Pokémon TCG Live reads and writes, and a plain
 * CSV for spreadsheets.
 */
import { toCsv } from '../../export/csv';
import { renderLines } from '../../export/lists';
import type { ExportFormat, ExportRow, LineStyle } from '../../export/types';
import type { Printing } from '../types';

/** "063" → "63": TCG Live writes numbers without leading zeros. Gallery numbers ("TG01") stay as printed. */
export function liveNumber(number: string): string {
  return /^\d+$/.test(number) ? String(Number(number)) : number;
}

/** `4 Pikachu ex` plain; `4 Pikachu ex SVI 63` detailed, as Pokémon TCG Live writes a deck. */
export function formatPokemonExportLine(row: ExportRow, style: LineStyle): string {
  const plain = `${row.qty} ${row.exportName}`;
  if (style === 'plain' || !row.printing) return plain;
  return `${plain} ${row.printing.set.toUpperCase()} ${liveNumber(row.printing.number)}`;
}

const SECTIONS = [
  { category: 'Pokemon', heading: 'Pokémon' },
  { category: 'Trainer', heading: 'Trainer' },
  { category: 'Energy', heading: 'Energy' },
] as const;

function categoryOf(printing: Printing): string {
  const category = printing.attrs?.category;
  if (category === 'Pokemon' || category === 'Trainer' || category === 'Energy') return category;
  // A card TCGdex hasn't put in a category yet.
  return /\bEnergy$/.test(printing.name) ? 'Energy' : 'Pokemon';
}

/** Pokémon TCG Live's deck text: a section per card type, then the total. */
export const tcgLiveDeckList: ExportFormat = {
  id: 'tcg-live',
  label: 'Pokémon TCG Live',
  extension: 'txt',
  mimeType: 'text/plain',
  supportsGrouping: true,
  supportsExtraColumns: false,
  note: "Pokémon TCG Live's deck text, in Pokémon, Trainer and Energy sections. Live finds English cards by set code and number.",
  render(rows: ExportRow[]): string {
    const out: string[] = [];
    for (const { category, heading } of SECTIONS) {
      const section = rows.filter((row) => categoryOf(row.reference) === category);
      if (section.length === 0) continue;
      const count = section.reduce((sum, row) => sum + row.qty, 0);
      out.push(`${heading}: ${count}`, ...renderLines(section, 'detailed', formatPokemonExportLine), '');
    }
    out.push(`Total Cards: ${rows.reduce((sum, row) => sum + row.qty, 0)}`);
    return out.join('\n') + '\n';
  },
};

const LANGUAGE_NAMES: Readonly<Record<string, string>> = { en: 'English', ja: 'Japanese', ko: 'Korean' };

/** One row a card, for spreadsheets. */
export function pokemonCsv(finishLabel: (finish: string) => string): ExportFormat {
  return {
    id: 'csv',
    label: 'CSV',
    extension: 'csv',
    mimeType: 'text/csv',
    supportsGrouping: true,
    supportsExtraColumns: false,
    note: 'For spreadsheets. Grouping by name leaves set and number empty.',
    render(rows: ExportRow[]): string {
      const header = ['Quantity', 'Name', 'Set code', 'Set', 'Number', 'Finish', 'Language', 'Condition', 'Category', 'Rarity'];
      const lines = rows.map((row) => [
        row.qty,
        row.exportName,
        row.printing?.set.toUpperCase() ?? '',
        row.printing?.setName ?? '',
        row.printing?.number ?? '',
        row.finish ? finishLabel(row.finish) : '',
        row.lang ? (LANGUAGE_NAMES[row.lang] ?? row.lang) : '',
        row.condition ?? '',
        categoryOf(row.reference),
        String(row.printing?.attrs?.rarity ?? ''),
      ]);
      return toCsv(header, lines);
    },
  };
}
