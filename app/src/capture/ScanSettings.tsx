/** The batch's settings for scanning: lock to sets, everything foil, language, condition. */
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import type { GameAdapter } from '../games/adapter';
import { getGame } from '../games/registry';
import { loadSets } from '../games/indexClient';
import { searchSets, type SetInfo } from '../games/sets';
import type { GameId } from '../games/types';
import { updateBatchSettings } from '../session/batches';
import type { Batch } from '../session/types';
import { BUTTON_SECONDARY, FIELD } from '../ui/styles';
import { Switch } from '../ui/Switch';

const CHIP = 'press inline-flex min-h-11 items-center gap-2 rounded-lg bg-zinc-800 px-3 text-sm text-zinc-100';
// 16 px on phones: iOS zooms in on fields with smaller text.
const SELECT = 'min-h-11 max-w-[9.5rem] rounded-lg border border-zinc-700 bg-zinc-800 px-2 text-base text-zinc-100 sm:text-sm';
const SET_CODE = /^[a-z0-9]{2,6}$/;

type SetsState = { status: 'loading' } | { status: 'ready'; sets: SetInfo[] } | { status: 'missing' };

/** The index's set list; `missing` for an index built before it existed (codes are then typed). */
function useSets(game: GameId): SetsState {
  const [state, setState] = useState<SetsState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    loadSets(game).then(
      (sets) => !cancelled && setState(sets ? { status: 'ready', sets } : { status: 'missing' }),
      () => !cancelled && setState({ status: 'missing' }),
    );
    return () => {
      cancelled = true;
    };
  }, [game]);
  return state;
}

function SetLockEditor({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const sets = useSets(batch.game);
  const [query, setQuery] = useState('');
  const listId = useId();
  const locked = batch.settings.lockSets ?? [];
  // Shown at once: the saved list comes back from the database a moment later.
  const [shown, setShown] = useState(locked);
  useEffect(() => setShown(batch.settings.lockSets ?? []), [batch.settings.lockSets]);
  // How many times the count changed, so it bounces on each tick (never on first draw).
  const [bumps, setBumps] = useState(0);
  const known = sets.status === 'ready' ? new Map(sets.sets.map((set) => [set.code, set])) : null;
  const typed = query.trim().toLowerCase();
  // A checklist that stays put: with a search, its matches (ticked or not, in place); without one,
  // the locked sets. Ticking a set never moves its row.
  const rows: { code: string; set?: SetInfo }[] =
    sets.status === 'ready' && typed
      ? searchSets(sets.sets, query).map((set) => ({ code: set.code, set }))
      : shown.map((code) => ({ code, set: known?.get(code) }));

  const save = (next: string[]) => {
    setShown(next);
    setBumps((n) => n + 1);
    void updateBatchSettings(batch.id, { lockSets: next });
  };
  const toggle = (code: string) => save(shown.includes(code) ? shown.filter((other) => other !== code) : [...shown, code]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const first = rows.find((row) => !shown.includes(row.code));
    if (sets.status === 'ready' && typed && first) toggle(first.code);
    else if (sets.status === 'missing' && SET_CODE.test(typed) && !shown.includes(typed)) {
      save([...shown, typed]);
      setQuery('');
    }
  };

  return (
    <div className="flex w-full flex-col gap-2 rounded-xl bg-zinc-800/40 p-3">
      <p className="text-xs text-zinc-400">
        Only printings from these sets, and their tokens, are considered, which settles look-alike printings. A card
        from another set waits for review instead of being added.
      </p>
      <p aria-live="polite" className="text-sm font-semibold text-accent-strong">
        <span key={bumps} className={`inline-block ${bumps > 0 ? 'badge-bump' : ''}`}>
          {shown.length === 0
            ? 'Any set'
            : `${shown.length} set${shown.length === 1 ? '' : 's'} locked: ${shown.map((code) => code.toUpperCase()).join(', ')}`}
        </span>
      </p>
      <input
        aria-label="Add a set"
        role="combobox"
        aria-expanded={rows.length > 0}
        aria-controls={listId}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={query}
        placeholder={sets.status === 'missing' ? 'Set code, e.g. LTR' : 'Set name or code'}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={onKeyDown}
        className={FIELD}
      />
      {rows.length > 0 && (
        <ul id={listId} role="listbox" aria-multiselectable="true" aria-label={typed ? 'Matching sets' : 'Locked sets'} className="flex flex-col gap-1">
          {rows.map(({ code, set }) => {
            const on = shown.includes(code);
            return (
              <li
                key={code}
                role="option"
                aria-selected={on}
                onClick={() => toggle(code)}
                className={`press flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm ${
                  on ? 'set-ticked bg-accent-soft' : 'bg-zinc-800/60 hover:bg-zinc-700'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="font-mono">{code.toUpperCase()}</span>
                  {set && ` · ${set.name}`}
                  {set?.released && <span className="text-zinc-400"> · {set.released.slice(0, 4)}</span>}
                </span>
                <span aria-hidden="true" className="set-tick">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path pathLength={1} d="M5 12l5 5 9-10" />
                  </svg>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {sets.status === 'missing' && (
        <p className="text-xs text-zinc-400">This card index has no set list yet: type a set code and press Enter.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {shown.length > 0 && (
          <button type="button" onClick={() => save([])} className={BUTTON_SECONDARY}>
            Any set
          </button>
        )}
        <button type="button" onClick={onClose} className={BUTTON_SECONDARY}>
          Done
        </button>
      </div>
    </div>
  );
}

export function ScanSettings({ batch }: { batch: Batch }) {
  const game = getGame(batch.game);
  const [editingSets, setEditingSets] = useState(false);
  const locked = batch.settings.lockSets ?? [];
  // Shown at once: the saved setting comes back from the database a moment later.
  const saved = batch.settings.foil === true;
  const [foil, setFoil] = useState(saved);
  useEffect(() => setFoil(saved), [saved]);

  return (
    <section aria-label="Scan settings" className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-expanded={editingSets}
        onClick={() => setEditingSets((open) => !open)}
        className={`${CHIP} ${locked.length ? 'ring-1 ring-accent/70' : ''}`}
      >
        Sets: {locked.length ? locked.map((code) => code.toUpperCase()).join(', ') : 'any'}
      </button>
      <label className={`${CHIP} cursor-pointer ${foil ? 'ring-1 ring-accent/70' : ''}`}>
        <Switch
          checked={foil}
          onChange={(on) => {
            setFoil(on);
            void updateBatchSettings(batch.id, { foil: on });
          }}
        />
        {foilSettingLabel(game)}
      </label>
      <select
        aria-label="Language"
        value={batch.settings.defaultLang}
        onChange={(event) => void updateBatchSettings(batch.id, { defaultLang: event.target.value })}
        className={SELECT}
      >
        {game.languages.map((choice) => (
          <option key={choice.code} value={choice.code}>
            {choice.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Condition"
        value={batch.settings.defaultCondition}
        onChange={(event) => void updateBatchSettings(batch.id, { defaultCondition: event.target.value })}
        className={SELECT}
      >
        {game.conditions.map((choice) => (
          <option key={choice.code} value={choice.code}>
            {choice.label}
          </option>
        ))}
      </select>
      {editingSets && <SetLockEditor batch={batch} onClose={() => setEditingSets(false)} />}
    </section>
  );
}

/** What the "everything is foil" setting is called; where finishes are rarities, it picks between those of one code. */
const foilSettingLabel = (game: GameAdapter) => (game.rarityFinishes ? 'Highest rarity' : `All ${game.foilLabel.toLowerCase()}`);

/** The batch's scan settings in a few words, for the button that opens them: "TRK · Nonfoil · EN · NM". */
export function settingsSummary(batch: Batch): string {
  const game = getGame(batch.game);
  const locked = batch.settings.lockSets ?? [];
  const plain = game.rarityFinishes ? 'Lowest rarity' : (game.finishes.find((choice) => !game.isFoil(choice.code))?.label ?? 'Plain');
  return [
    locked.length ? locked.map((code) => code.toUpperCase()).join(', ') : 'Any set',
    batch.settings.foil === true ? foilSettingLabel(game) : plain,
    batch.settings.defaultLang.toUpperCase(),
    batch.settings.defaultCondition.toUpperCase(),
  ].join(' · ');
}
