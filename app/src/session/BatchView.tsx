import { useEffect, useState, type ChangeEvent } from 'react';
import { canShare, downloadText, shareText } from '../export/deliver';
import { ExportPanel } from '../export/ExportPanel';
import { settingsSummary } from '../capture/ScanSettings';
import { getGame, thumbnailUrl } from '../games/registry';
import { printingCode } from '../review/explain';
import { PrintingPicker } from '../search/PrintingPicker';
import { DoneLabel, useDoneFlash } from '../ui/DoneButton';
import { Icon } from '../ui/icons';
import { Sheet } from '../ui/Sheet';
import { BUTTON_DANGER, BUTTON_PRIMARY, BUTTON_SECONDARY, FIELD, LABEL } from '../ui/styles';
import { backupFileName, BackupError, createBackup, parseBackup, restoreBackup } from './backup';
import {
  changeItemPrinting,
  changeQuantity,
  deleteBatch,
  mergeBatches,
  removeItem,
  restoreItem,
  updateBatch,
  updateBatchSettings,
  updateItem,
} from './batches';
import { logEvent, logPrinting } from './testLog';
import type { Batch, BatchItem } from './types';
import type { BatchesState } from './useBatches';
import { GameMark, NewBatchSheet } from './NewBatch';

// 16 px on phones: iOS zooms in on fields with smaller text.
const SMALL_FIELD = 'min-h-11 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-base text-zinc-100 sm:text-sm';
const STEPPER = 'flex size-11 items-center justify-center rounded-xl text-xl text-zinc-100 hover:bg-zinc-700';

/**
 * One batch row, compact: name, set and number, and the quantity. Finish,
 * language, condition, Change printing and Remove open with Edit (each row
 * was about 200 px tall, so Export was 25 screens down a 95-card batch).
 * Removing a row, or its last copy, can be undone (`onRemoved`).
 */
function ItemRow({ item, batch, onRemoved }: { item: BatchItem; batch: Batch; onRemoved: (item: BatchItem) => void }) {
  const game = batch.game;
  const adapter = getGame(game);
  const [changing, setChanging] = useState(false);
  const [editing, setEditing] = useState(false);
  const { printing } = item;
  const name = printing.exportName ?? printing.name;
  // The name printed on the card, when it isn't its own (exports keep its own).
  const shown = printing.printedName ?? name;
  const code = printingCode(printing);

  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-zinc-800/50 py-1.5 pr-1.5 pl-2">
      <div className="flex items-center justify-between gap-2.5">
        {printing.image ? (
          <img src={thumbnailUrl(game, printing.image)} alt="" loading="lazy" className="h-[47px] w-[34px] flex-none rounded bg-zinc-800 object-cover" />
        ) : (
          <span aria-hidden="true" className="h-[47px] w-[34px] flex-none rounded bg-zinc-800" />
        )}
        <button
          type="button"
          aria-expanded={editing}
          onClick={() => setEditing((open) => !open)}
          className="flex min-w-0 flex-1 flex-col items-start text-left"
        >
          <span className="line-clamp-2 text-[15px] leading-tight font-semibold">{shown}</span>
          {shown !== name && <span className="truncate text-[11px] text-zinc-400">{name}</span>}
          <span className="flex w-full min-w-0 items-baseline gap-1 text-xs text-zinc-400">
            <span className="truncate">
              <span className="whitespace-nowrap">{code}</span> · {printing.setName}
              {adapter.rarityFinishes || adapter.isFoil(item.finish) ? ` · ${adapter.finishes.find((choice) => choice.code === item.finish)?.label ?? item.finish}` : ''}
            </span>
            {/* Named by what it shows (WCAG 2.5.3: "Sol Ring CMM 410 · Commander Masters, edit"). */}
            <span className="sr-only">, edit</span>
            <span aria-hidden="true" className="ml-auto flex-none text-zinc-300">
              Edit {editing ? '▾' : '▸'}
            </span>
          </span>
        </button>
        <div className="flex flex-none items-center rounded-xl bg-zinc-900/70">
          <button
            type="button"
            aria-label={`One fewer ${name}`}
            onClick={() => void changeQuantity(item.id, -1).then(() => (item.qty <= 1 ? onRemoved(item) : undefined))}
            className={STEPPER}
          >
            −
          </button>
          <span aria-label={`Quantity of ${name}`} className="w-6 text-center font-display text-base font-bold tabular-nums">
            {item.qty}
          </span>
          <button
            type="button"
            aria-label={`One more ${name}`}
            onClick={() => void changeQuantity(item.id, 1)}
            className={STEPPER}
          >
            +
          </button>
        </div>
      </div>
      {editing && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={`Finish of ${name}`}
            value={item.finish}
            onChange={(event) => void updateItem(item.id, { finish: event.target.value })}
            className={SMALL_FIELD}
          >
            {adapter.finishes
              .filter((choice) => printing.finishes.includes(choice.code) || choice.code === item.finish)
              .map((choice) => (
                <option key={choice.code} value={choice.code}>
                  {choice.label}
                </option>
              ))}
          </select>
          <select
            aria-label={`Language of ${name}`}
            value={item.lang}
            onChange={(event) => void updateItem(item.id, { lang: event.target.value })}
            className={SMALL_FIELD}
          >
            {/* A printing's own rare language, such as Phyrexian, stays selectable. */}
            {!adapter.languages.some((choice) => choice.code === item.lang) && (
              <option value={item.lang}>{item.lang}</option>
            )}
            {adapter.languages.map((choice) => (
              <option key={choice.code} value={choice.code}>
                {choice.label}
              </option>
            ))}
          </select>
          <select
            aria-label={`Condition of ${name}`}
            value={item.condition}
            onChange={(event) => void updateItem(item.id, { condition: event.target.value })}
            className={SMALL_FIELD}
          >
            {adapter.conditions.map((choice) => (
              <option key={choice.code} value={choice.code}>
                {choice.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={`Change printing of ${name}`}
            aria-expanded={changing}
            onClick={() => setChanging((open) => !open)}
            className="ml-auto min-h-11 rounded-md px-2 text-sm text-zinc-300 hover:text-zinc-100"
          >
            Change printing
          </button>
          <button
            type="button"
            aria-label={`Remove ${name}`}
            onClick={() => void removeItem(item.id).then(() => onRemoved(item))}
            className="min-h-11 rounded-md px-2 text-sm text-zinc-400 hover:text-red-300"
          >
            Remove
          </button>
        </div>
      )}
      {changing && (
        <PrintingPicker
          batch={batch}
          name={printing.name}
          onChoose={(chosen) => {
            setChanging(false);
            void changeItemPrinting(item, chosen, game).then(() =>
              logEvent({ type: 'printing-changed', readIds: item.scanIds ?? [], printing: logPrinting(chosen), from: logPrinting(item.printing) }),
            );
          }}
          onCancel={() => setChanging(false)}
        />
      )}
    </li>
  );
}

/** Merge, back up and restore: housekeeping for all batches. */
function ManageBatches({ state, batch }: { state: BatchesState; batch: Batch }) {
  // Only a batch of the same game can be merged in.
  const others = state.batches.filter((candidate) => candidate.id !== batch.id && candidate.game === batch.game);
  const [mergeFrom, setMergeFrom] = useState('');
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const source = others.find((candidate) => candidate.id === mergeFrom) ?? others[0];
  const merged = useDoneFlash();
  const backedUp = useDoneFlash();
  const sharedBackup = useDoneFlash();

  const merge = async () => {
    if (!source) return;
    if (!window.confirm(`Move every card from “${source.name}” into “${batch.name}”, and delete “${source.name}”?`)) return;
    try {
      await mergeBatches(source.id, batch.id);
      setMergeFrom('');
      setMessage({ text: `Merged “${source.name}” into “${batch.name}”.`, failed: false });
      merged.flash('Merged');
    } catch {
      setMessage({ text: "Couldn't merge the batches.", failed: true });
    }
  };

  const backup = async (share: boolean) => {
    try {
      const text = JSON.stringify(await createBackup());
      const fileName = backupFileName();
      if (share) {
        if (await shareText(fileName, text, 'application/json')) {
          setMessage({ text: 'Backup shared.', failed: false });
          sharedBackup.flash('Shared');
        }
      } else {
        downloadText(fileName, text, 'application/json');
        setMessage({ text: `Saved ${fileName}.`, failed: false });
        backedUp.flash('Backup saved');
      }
    } catch {
      setMessage({ text: "Couldn't make the backup.", failed: true });
    }
  };

  const restore = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = parseBackup(await file.text());
      const cards = parsed.batches.reduce((sum, b) => sum + b.items.reduce((n, item) => n + item.qty, 0), 0);
      const what = `${parsed.batches.length} batch${parsed.batches.length === 1 ? '' : 'es'} with ${cards} card${cards === 1 ? '' : 's'}`;
      if (!window.confirm(`Restore ${what} from ${file.name}? Nothing here is overwritten.`)) return;
      const summary = await restoreBackup(parsed);
      setMessage({
        text:
          `Restored ${summary.batches} batch${summary.batches === 1 ? '' : 'es'}, ${summary.cards} card${summary.cards === 1 ? '' : 's'} and ${summary.reviews} to review.` +
          (summary.copies ? ` ${summary.copies} already existed, so they were added as copies marked “(restored)”.` : ''),
        failed: false,
      });
    } catch (error) {
      setMessage({ text: error instanceof BackupError ? error.message : "Couldn't restore that backup.", failed: true });
    }
  };

  return (
    <details className="rounded-xl bg-zinc-800/40">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Merge, back up, restore</summary>
      <div className="flex flex-col gap-4 p-3 pt-1">
        {others.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
              <span className={LABEL}>Merge another batch into this one</span>
              <select value={source?.id ?? ''} onChange={(event) => setMergeFrom(event.target.value)} className={FIELD}>
                {others.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={() => void merge()} data-done={merged.done ? '' : undefined} className={`${BUTTON_SECONDARY} done-button`}>
              <DoneLabel done={merged.done}>Merge</DoneLabel>
            </button>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <p className="text-sm text-zinc-300">
            Your batches live only in this browser. A backup file keeps every batch, its cards and the cards waiting for
            review, so nothing is lost if the browser's storage is cleared.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void backup(false)} data-done={backedUp.done ? '' : undefined} className={`${BUTTON_SECONDARY} done-button`}>
              <DoneLabel done={backedUp.done}>Download backup</DoneLabel>
            </button>
            {canShare() && (
              <button type="button" onClick={() => void backup(true)} data-done={sharedBackup.done ? '' : undefined} className={`${BUTTON_SECONDARY} done-button`}>
                <DoneLabel done={sharedBackup.done}>Share backup</DoneLabel>
              </button>
            )}
            <label className={`${BUTTON_SECONDARY} cursor-pointer`}>
              Restore from backup
              <input type="file" accept="application/json,.json" aria-label="Restore from backup" className="sr-only" onChange={(event) => void restore(event)} />
            </label>
          </div>
        </div>
        {message && (
          <p role={message.failed ? 'alert' : 'status'} className={`text-sm ${message.failed ? 'text-amber-300' : 'text-emerald-300'}`}>
            {message.text}
          </p>
        )}
      </div>
    </details>
  );
}

function BatchHeader({ state, batch }: { state: BatchesState; batch: Batch }) {
  const game = getGame(batch.game);
  const [name, setName] = useState(batch.name);
  const [location, setLocation] = useState(batch.location ?? '');
  const [options, setOptions] = useState(false);
  const [newBatch, setNewBatch] = useState(false);

  useEffect(() => {
    setName(batch.name);
    setLocation(batch.location ?? '');
  }, [batch.id, batch.name, batch.location]);

  const saveName = () => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== batch.name) void updateBatch(batch.id, { name: trimmed });
    else setName(batch.name);
  };

  const saveLocation = () => {
    const trimmed = location.trim();
    if (trimmed !== (batch.location ?? '')) void updateBatch(batch.id, { location: trimmed });
  };

  const removeBatch = () => {
    if (!window.confirm(`Delete “${batch.name}” and all its cards? This can't be undone.`)) return;
    setOptions(false);
    void deleteBatch(batch.id);
  };

  return (
    <section aria-label="Batch details" className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        {/* The batch's name is the title; tapping it switches batches (a select laid over it). */}
        <label className="relative flex min-h-11 min-w-0 flex-1 items-center">
          <span className="sr-only">Current batch</span>
          <span aria-hidden="true" className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-display text-[1.6rem] font-bold tracking-tight">{batch.name}</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="flex-none text-zinc-400">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </span>
          <select
            value={batch.id}
            onChange={(event) => state.selectBatch(event.target.value)}
            className="absolute inset-0 w-full cursor-pointer opacity-0"
          >
            {state.batches.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          aria-label="Batch options"
          onClick={() => setOptions(true)}
          className="flex size-11 flex-none items-center justify-center rounded-xl text-zinc-300 hover:bg-zinc-800"
        >
          <Icon name="more" />
        </button>
      </div>
      <p className="flex min-w-0 items-center gap-2 text-sm text-zinc-400">
        <GameMark game={batch.game} size="sm" />
        <span className="truncate">
          {game.displayName} · {batch.location ? `${batch.location} · ` : ''}
          {settingsSummary(batch)}
        </span>
      </p>
      <NewBatchSheet
        open={newBatch}
        onClose={() => setNewBatch(false)}
        defaultGame={batch.game}
        defaultName={`Batch ${state.batches.length + 1}`}
        onCreated={state.selectBatch}
      />
      <Sheet open={options} onClose={() => setOptions(false)} title="Batch options">
        <button
          type="button"
          onClick={() => {
            setOptions(false);
            setNewBatch(true);
          }}
          className={`${BUTTON_SECONDARY} self-start`}
        >
          New batch
        </button>
        <details className="rounded-xl bg-zinc-800/40">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">Batch settings</summary>
          <div className="flex flex-col gap-3 p-3 pt-1">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Batch name</span>
                <input value={name} onChange={(event) => setName(event.target.value)} onBlur={saveName} className={FIELD} />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Location (optional)</span>
                <input
                  value={location}
                  placeholder="Box 3 – Rares"
                  onChange={(event) => setLocation(event.target.value)}
                  onBlur={saveLocation}
                  className={FIELD}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Language for new cards</span>
                <select
                  value={batch.settings.defaultLang}
                  onChange={(event) => void updateBatchSettings(batch.id, { defaultLang: event.target.value })}
                  className={FIELD}
                >
                  {game.languages.map((choice) => (
                    <option key={choice.code} value={choice.code}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className={LABEL}>Condition for new cards</span>
                <select
                  value={batch.settings.defaultCondition}
                  onChange={(event) => void updateBatchSettings(batch.id, { defaultCondition: event.target.value })}
                  className={FIELD}
                >
                  {game.conditions.map((choice) => (
                    <option key={choice.code} value={choice.code}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button type="button" onClick={removeBatch} className={`${BUTTON_DANGER} self-start`}>
              Delete batch
            </button>
          </div>
        </details>
        <ManageBatches state={state} batch={batch} />
      </Sheet>
    </section>
  );
}

/** How long "Removed X · Undo" offers to put a batch row back. */
const REMOVED_MS = 6000;

export function BatchView({ state, onAddCards }: { state: BatchesState; onAddCards: () => void }) {
  const { active, items, storageFailed } = state;
  const [exporting, setExporting] = useState(false);
  const [removed, setRemoved] = useState<{ item: BatchItem; key: number } | null>(null);
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), REMOVED_MS);
    return () => clearTimeout(timer);
  }, [removed]);
  if (!active) return storageFailed ? null : <p className="text-sm text-zinc-400">Opening your batches…</p>;

  const total = items.reduce((sum, item) => sum + item.qty, 0);
  const adapter = getGame(active.game);
  const foils = items.reduce((sum, item) => sum + (adapter.isFoil(item.finish) ? item.qty : 0), 0);
  const foilWord = adapter.foilLabel.toLowerCase();

  return (
    <div className="flex flex-col gap-4">
      <BatchHeader state={state} batch={active} />
      <dl aria-label="Totals" className="grid grid-cols-3 gap-2">
        {[
          { label: total === 1 ? 'card' : 'cards', value: total, accent: false },
          { label: 'unique', value: items.length, accent: false },
          { label: foils === 1 ? foilWord : `${foilWord}s`, value: foils, accent: true },
        ].map(({ label, value, accent }) => (
          <div key={label} className="flex flex-col-reverse rounded-2xl bg-zinc-800/50 px-3 py-2.5">
            <dt className="text-sm text-zinc-400">{label}</dt>
            <dd className={`font-display text-3xl leading-tight font-bold tracking-tight tabular-nums ${accent ? 'text-accent' : 'text-zinc-50'}`}>{value}</dd>
          </div>
        ))}
      </dl>
      {items.length > 0 && (
        <button type="button" onClick={() => setExporting(true)} className={`${BUTTON_PRIMARY} min-h-12 gap-2 text-base font-semibold`}>
          <Icon name="download" size={20} strokeWidth={2.2} />
          Export list
        </button>
      )}
      <section aria-label="Cards in batch" className="flex flex-col gap-2">
        <h2 className="sr-only" data-testid="batch-total">
          {total} card{total === 1 ? '' : 's'}
        </h2>
        {items.length === 0 ? (
          <div className="flex flex-col items-start gap-2 rounded-xl bg-zinc-800/40 p-4">
            <p className="text-sm text-zinc-300">This batch is empty.</p>
            <button type="button" onClick={onAddCards} className={BUTTON_SECONDARY}>
              Add cards
            </button>
          </div>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {items.map((item) => (
              <ItemRow key={item.id} item={item} batch={active} onRemoved={(item) => setRemoved({ item, key: Date.now() })} />
            ))}
          </ul>
        )}
      </section>
      <Sheet open={exporting && items.length > 0} onClose={() => setExporting(false)} title={`Export ${total} card${total === 1 ? '' : 's'}`}>
        {items.length > 0 && <ExportPanel batch={active} items={items} />}
      </Sheet>
      {removed && (
        <div role="status" className="fixed inset-x-0 bottom-[calc(var(--nav)+0.75rem)] z-30 px-4">
          <div className="mx-auto flex max-w-3xl items-center gap-3 rounded-xl bg-zinc-100 p-3 text-sm text-zinc-900 shadow-lg">
            <span className="min-w-0 flex-1 truncate">
              Removed {removed.item.qty > 1 ? `${removed.item.qty} × ` : ''}
              {removed.item.printing.exportName ?? removed.item.printing.name}
            </span>
            <button
              type="button"
              onClick={() => {
                const { item } = removed;
                setRemoved(null);
                void restoreItem(item);
              }}
              className="min-h-11 rounded-lg px-3 font-semibold text-violet-800 hover:bg-zinc-200"
            >
              Undo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
