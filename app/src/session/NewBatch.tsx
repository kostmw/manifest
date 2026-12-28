import { useEffect, useState } from 'react';
import { allGames } from '../games/registry';
import type { GameId } from '../games/types';
import { Sheet } from '../ui/Sheet';
import { BUTTON_PRIMARY, FIELD, LABEL } from '../ui/styles';
import { createBatch } from './batches';

/** A game's colours on its tile: a mark of the brand's own, not the game's logo. */
const MARKS: Record<GameId, { letter: string; className: string }> = {
  mtg: { letter: 'M', className: 'bg-gradient-to-br from-amber-300 to-orange-500 text-orange-950' },
  pokemon: { letter: 'P', className: 'bg-gradient-to-br from-yellow-200 to-sky-400 text-sky-950' },
  yugioh: { letter: 'Y', className: 'bg-gradient-to-br from-fuchsia-300 to-violet-600 text-violet-950' },
};

export function GameMark({ game, size = 'md' }: { game: GameId; size?: 'sm' | 'md' }) {
  const mark = MARKS[game];
  return (
    <span
      aria-hidden="true"
      className={`flex flex-none items-center justify-center font-display font-bold ${mark.className} ${
        size === 'sm' ? 'size-6 rounded-md text-sm' : 'size-11 rounded-xl text-2xl'
      }`}
    >
      {mark.letter}
    </span>
  );
}

/**
 * A new batch is for one game: its cards are searched, scanned and exported
 * as that game's. The game of the batch in use comes first chosen.
 */
export function NewBatchSheet({
  open,
  onClose,
  defaultGame,
  defaultName,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  defaultGame: GameId;
  defaultName: string;
  onCreated: (id: string) => void;
}) {
  const [game, setGame] = useState<GameId>(defaultGame);
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setGame(defaultGame);
    setName(defaultName);
  }, [open, defaultGame, defaultName]);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const created = await createBatch(name.trim() || defaultName, game);
      onCreated(created.id);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="New batch">
      <fieldset className="flex flex-col gap-2">
        <legend className={`${LABEL} mb-2`}>Game</legend>
        {allGames().map((candidate) => {
          const chosen = candidate.id === game;
          return (
            <label
              key={candidate.id}
              className={`press flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border-2 px-3 py-2 ${
                chosen ? 'border-accent bg-accent-soft' : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
              }`}
            >
              <input type="radio" name="new-batch-game" value={candidate.id} checked={chosen} onChange={() => setGame(candidate.id)} className="sr-only" />
              <GameMark game={candidate.id} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-base leading-tight font-semibold">{candidate.displayName}</span>
                <span className="truncate text-xs text-zinc-400">
                  {candidate.dataSource.name} · {candidate.languages.map((choice) => choice.label).slice(0, 3).join(', ')}
                  {candidate.languages.length > 3 ? '…' : ''}
                </span>
              </span>
              <span aria-hidden="true" className={`flex size-6 flex-none items-center justify-center rounded-full border-2 ${chosen ? 'border-accent bg-accent' : 'border-zinc-600'}`}>
                {chosen && <span className="size-2 rounded-full bg-accent-ink" />}
              </span>
            </label>
          );
        })}
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className={LABEL}>Batch name</span>
        <input value={name} onChange={(event) => setName(event.target.value)} className={FIELD} />
      </label>
      <button type="button" disabled={busy} onClick={() => void create()} className={`${BUTTON_PRIMARY} min-h-12 text-base font-semibold`}>
        Create batch
      </button>
    </Sheet>
  );
}
