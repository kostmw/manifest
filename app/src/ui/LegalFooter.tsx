import { Fragment } from 'react';
import { allGames } from '../games/registry';
import { OfflineLine } from './OfflineStatus';

export function LegalFooter() {
  const sources = allGames().map((game) => game.dataSource);
  return (
    <footer className="px-4 pb-4 text-xs leading-relaxed text-zinc-400">
      <OfflineLine />
      <p>
        Manifest is unofficial fan content. It is not affiliated with, endorsed by, or sponsored by Wizards of the
        Coast, The Pokémon Company, or Konami. Card data ©{' '}
        {sources.map((source, index) => (
          <Fragment key={source.url}>
            {index > 0 && (index === sources.length - 1 ? ' and ' : ', ')}
            <a className="underline hover:text-zinc-300" href={source.url} rel="noreferrer" target="_blank">
              {source.name}
            </a>
          </Fragment>
        ))}
        . Card images never leave your device.
      </p>
    </footer>
  );
}
