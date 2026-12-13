import { describe, expect, it } from 'vitest';
import type { ExportContext, ExportRow } from '../../export/types';
import type { Printing } from '../types';
import { pokemon, pokemonDefaultFinish } from './adapter';
import { formatPokemonExportLine, liveNumber } from './exports';

const printing = (name: string, set: string, number: string, category: string, extra: Partial<Printing> = {}): Printing => ({
  id: `en-${set}-${number}`,
  name,
  set,
  setName: set.toUpperCase(),
  number,
  finishes: ['normal', 'reverse'],
  lang: 'en',
  attrs: { category, rarity: 'Common' },
  ...extra,
});

const row = (qty: number, card: Printing, finish = 'normal'): ExportRow => ({
  qty,
  name: card.name,
  exportName: card.name,
  printing: card,
  finish,
  lang: card.lang,
  condition: 'NM',
  reference: card,
  addedAt: '2026-12-12T00:00:00Z',
});

const context: ExportContext = {
  batchName: 'Binder 1',
  createdAt: '2026-12-12T00:00:00Z',
  generatedAt: '2026-12-12T00:00:00Z',
  groupBy: 'printing',
  extraColumnIds: [],
};

const gardevoir = printing('Gardevoir ex', 'svi', '086', 'Pokemon', { finishes: ['holo'] });
const arven = printing('Arven', 'svi', '166', 'Trainer');
const iono = printing('Iono', 'pal', '185', 'Trainer');
const energy = printing('Basic Psychic Energy', 'sve', '5', 'Energy', { finishes: ['normal'] });
const rows = [row(2, gardevoir, 'holo'), row(4, arven), row(1, arven, 'reverse'), row(4, iono), row(10, energy)];

const format = (id: string) => pokemon.exportFormats.find((candidate) => candidate.id === id)!;

describe('Pokémon exports', () => {
  it('writes plain and Live-style lines', () => {
    expect(formatPokemonExportLine(row(4, arven), 'plain')).toBe('4 Arven');
    expect(formatPokemonExportLine(row(4, arven), 'detailed')).toBe('4 Arven SVI 166');
    expect(formatPokemonExportLine(row(2, gardevoir), 'detailed')).toBe('2 Gardevoir ex SVI 86');
    expect(liveNumber('GG44')).toBe('GG44');
  });

  it('offers a plain list, TCG Live deck text, Markdown and CSV', () => {
    expect(pokemon.exportFormats.map((candidate) => candidate.id)).toEqual(['plain', 'tcg-live', 'markdown', 'csv']);
  });

  it('writes Pokémon TCG Live deck text in its sections', () => {
    expect(format('tcg-live').render(rows, context)).toBe(
      ['Pokémon: 2', '2 Gardevoir ex SVI 86', '', 'Trainer: 9', '5 Arven SVI 166', '4 Iono PAL 185', '', 'Energy: 10', '10 Basic Psychic Energy SVE 5', '', 'Total Cards: 21', ''].join(
        '\n',
      ),
    );
  });

  it('writes one CSV row a card and finish', () => {
    expect(format('csv').render(rows.slice(1, 3), context)).toBe(
      [
        'Quantity,Name,Set code,Set,Number,Finish,Language,Condition,Category,Rarity',
        '4,Arven,SVI,SVI,166,Normal,English,NM,Trainer,Common',
        '1,Arven,SVI,SVI,166,Reverse holo,English,NM,Trainer,Common',
        '',
      ].join('\n'),
    );
  });

  it('puts the Markdown table and a plain list together', () => {
    const markdown = format('markdown').render(rows, context);
    expect(markdown).toContain('| 2 | Gardevoir ex | SVI | 086 | Holo | en |');
    expect(markdown).toContain('```text\n2 Gardevoir ex\n5 Arven\n4 Iono\n10 Basic Psychic Energy\n```');
  });
});

describe('pokemonDefaultFinish', () => {
  it('adds plain cards plain, holo cards holo, and reverse holo when the batch asks', () => {
    expect(pokemonDefaultFinish({ finishes: ['normal', 'reverse'] }, false)).toBe('normal');
    expect(pokemonDefaultFinish({ finishes: ['normal', 'reverse'] }, true)).toBe('reverse');
    expect(pokemonDefaultFinish({ finishes: ['holo'] }, false)).toBe('holo');
    expect(pokemonDefaultFinish({ finishes: ['holo'] }, true)).toBe('holo');
    expect(pokemon.isFoil('reverse')).toBe(true);
    expect(pokemon.isFoil('holo')).toBe(false);
  });
});
