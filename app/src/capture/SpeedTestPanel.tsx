/** Under "Debugging": the speed test (recognize/speedTest.ts), for measuring a phone without cards. */
import { proxy } from 'comlink';
import { useState } from 'react';
import { getGame } from '../games/registry';
import type { GameId } from '../games/types';
import { summarizeSpeed, speedText, type SpeedSample, type SpeedSummary } from '../recognize/speedTest';
import { loadedRecognizer } from '../recognize/useRecognizer';
import { logEvent, testLogEnabled } from '../session/testLog';
import { DoneLabel, useDoneFlash } from '../ui/DoneButton';
import { BUTTON_SECONDARY } from '../ui/styles';

/** What the device says about itself, for comparing phones. */
export function deviceLine(): string {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ? `${nav.hardwareConcurrency} cores` : null;
  const memory = nav.deviceMemory ? `${nav.deviceMemory} GB` : null;
  return [nav.userAgent, cores, memory].filter(Boolean).join(' · ');
}

export function SpeedTestPanel({ game }: { game: GameId }) {
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ text: string; summary: SpeedSummary; samples: SpeedSample[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { done, flash } = useDoneFlash();

  const run = async () => {
    setError(null);
    setResult(null);
    setRunning({ done: 0, total: 0 });
    try {
      const recognizer = await loadedRecognizer(game);
      const samples = await recognizer.speedTest(game, proxy((doneCards: number, total: number) => setRunning({ done: doneCards, total })));
      const summary = summarizeSpeed(samples);
      if (summary.cards === 0) {
        setError("Couldn't fetch the card pictures. The speed test needs the internet for them.");
        return;
      }
      const device = deviceLine();
      const text = speedText(summary, device);
      setResult({ text, summary, samples });
      if (testLogEnabled()) logEvent({ type: 'speed-test', readIds: [], speed: { device, text, summary, samples } });
    } catch {
      setError("The speed test couldn't run: the scanner didn't load. Try again in a moment.");
    } finally {
      setRunning(null);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-800 p-2" data-testid="speed-test">
      <p>
        Times this phone reading {getGame(game).speedCards?.length ?? 0} cards (their pictures come from {getGame(game).dataSource.name}), as
        live mode would. Takes up to a minute; nothing is added to the batch.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={running !== null} onClick={() => void run()} className={BUTTON_SECONDARY}>
          {running ? `Testing… ${running.done}/${running.total || 12}` : 'Run speed test'}
        </button>
        {result && (
          <button
            type="button"
            data-done={done ? '' : undefined}
            className={`${BUTTON_SECONDARY} done-button`}
            onClick={() =>
              void navigator.clipboard?.writeText(result.text).then(
                () => flash('Copied'),
                () => flash('Select the text to copy'),
              )
            }
          >
            <DoneLabel done={done}>Copy result</DoneLabel>
          </button>
        )}
      </div>
      {result && (
        <pre role="status" data-testid="speed-result" className="text-[11px] leading-snug whitespace-pre-wrap text-zinc-300 select-text">
          {result.text}
        </pre>
      )}
      {result && testLogEnabled() && <p>Saved in the debug log too.</p>}
      {error && (
        <p role="status" className="text-amber-300">
          {error}
        </p>
      )}
    </div>
  );
}
