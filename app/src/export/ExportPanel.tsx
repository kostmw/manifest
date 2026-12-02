import { useEffect, useMemo, useState } from 'react';
import { getGame } from '../games/registry';
import type { Batch, BatchItem } from '../session/types';
import { DoneLabel, useDoneFlash } from '../ui/DoneButton';
import { BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD, LABEL } from '../ui/styles';
import { aggregate } from './aggregate';
import { canShare, downloadText, exportFileName, shareText } from './deliver';
import type { GroupBy } from './types';

export function ExportPanel({ batch, items }: { batch: Batch; items: readonly BatchItem[] }) {
  const game = getGame(batch.game);
  const [formatId, setFormatId] = useState(game.exportFormats[0]!.id);
  const [groupBy, setGroupBy] = useState<GroupBy>('printing');
  const [extraColumnIds, setExtraColumnIds] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const copied = useDoneFlash();
  const downloaded = useDoneFlash();
  const shared = useDoneFlash();

  const format = game.exportFormats.find((candidate) => candidate.id === formatId) ?? game.exportFormats[0]!;

  const output = useMemo(
    () =>
      format.render(aggregate(items, groupBy), {
        batchName: batch.name,
        location: batch.location,
        createdAt: batch.createdAt,
        generatedAt: new Date().toISOString(),
        groupBy,
        extraColumnIds,
      }),
    [format, items, groupBy, batch.name, batch.location, batch.createdAt, extraColumnIds],
  );

  useEffect(() => setStatus(''), [output]);

  const fileName = exportFileName(batch.name, format.id, format.extension);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      setStatus('Copied to clipboard.');
      copied.flash('Copied');
    } catch {
      setStatus("Couldn't copy. Use Download instead.");
    }
  };

  const share = async () => {
    try {
      if (await shareText(fileName, output, format.mimeType)) {
        setStatus('Shared.');
        shared.flash('Shared');
      }
    } catch {
      setStatus("Couldn't share. Use Download instead.");
    }
  };

  const toggleColumn = (id: string, on: boolean) =>
    setExtraColumnIds((current) => (on ? [...current, id] : current.filter((value) => value !== id)));

  return (
    <section aria-label="Export" className="flex flex-col gap-3">
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className={`${LABEL} mb-2`}>Format</legend>
        {game.exportFormats.map((candidate) => {
          const chosen = candidate.id === format.id;
          return (
            <label
              key={candidate.id}
              className={`press flex min-h-14 cursor-pointer flex-col justify-center gap-0.5 rounded-xl border-2 px-3 py-2 ${
                chosen ? 'border-accent bg-accent-soft' : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
              }`}
            >
              <input type="radio" name="export-format" value={candidate.id} checked={chosen} onChange={() => setFormatId(candidate.id)} className="sr-only" />
              <span className="text-sm leading-tight font-semibold">{candidate.label}</span>
              <span className="text-xs text-zinc-400">.{candidate.extension}</span>
            </label>
          );
        })}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        {format.supportsGrouping && (
          <label className="flex flex-col gap-1">
            <span className={LABEL}>Group by</span>
            <select
              value={groupBy}
              onChange={(event) => setGroupBy(event.target.value as GroupBy)}
              className={FIELD}
            >
              <option value="printing">Printing</option>
              <option value="name">Card name</option>
            </select>
          </label>
        )}
      </div>

      {format.supportsExtraColumns && (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
          <legend className={`${LABEL} mb-1`}>Extra columns</legend>
          {game.extraColumns.map((column) => (
            <label key={column.id} className="flex min-h-8 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={extraColumnIds.includes(column.id)}
                onChange={(event) => toggleColumn(column.id, event.target.checked)}
              />
              {column.label}
            </label>
          ))}
        </fieldset>
      )}

      {format.note && <p className="text-xs leading-relaxed text-zinc-400">{format.note}</p>}

      <pre
        data-testid="export-preview"
        tabIndex={0}
        aria-label="Export preview"
        className="max-h-72 overflow-auto rounded-lg bg-zinc-950 p-3 text-xs leading-relaxed text-zinc-200"
      >
        {output}
      </pre>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void copy()}
          data-done={copied.done ? '' : undefined}
          className={`${BUTTON_PRIMARY} done-button min-h-12 flex-1 text-base font-semibold`}
        >
          <DoneLabel done={copied.done}>Copy</DoneLabel>
        </button>
        <button
          type="button"
          onClick={() => {
            downloadText(fileName, output, format.mimeType);
            downloaded.flash('Downloaded');
          }}
          data-done={downloaded.done ? '' : undefined}
          className={`${BUTTON_SECONDARY} done-button min-h-12`}
        >
          <DoneLabel done={downloaded.done}>Download</DoneLabel>
        </button>
        {canShare() && (
          <button
            type="button"
            onClick={() => void share()}
            data-done={shared.done ? '' : undefined}
            className={`${BUTTON_SECONDARY} done-button min-h-12`}
          >
            <DoneLabel done={shared.done}>Share</DoneLabel>
          </button>
        )}
        <p aria-live="polite" className="w-full text-sm text-emerald-300 empty:hidden">
          {status}
        </p>
      </div>
    </section>
  );
}
