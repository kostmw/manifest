/** Small stroke icons, drawn in the current text colour. Decorative: the button or link around one names it. */
const PATHS = {
  scan: 'M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 8h6v8H9z',
  review: 'M9 11l3 3 8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9',
  batch: 'M8 3h11v16H8zM4 7v14h12',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4',
  // The cog is Lucide's "settings" icon (ISC licence).
  gear: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  photo: 'M3 5h18v14H3zM9 8.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM21 16l-5-5-8 8',
  sliders: 'M4 6h16M7 12h10M10 18h4',
  flashlight: 'M7 2h10v5l-3 4v11h-4V11L7 7zM12 14v2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  chevron: 'M9 6l6 6-6 6',
  check: 'M5 12l5 5 9-10',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22, strokeWidth = 1.9 }: { name: IconName; size?: number; strokeWidth?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3.2 : strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/**
 * The bottom tabs' icons, drawn in parts so that each can act out its tab when tapped (`play` changes
 * each tap: index.css's `.tab-icon` rules): Scan's frame closes on a card, Review's tick draws
 * itself, Batch's cards fan out, Search's lens looks around.
 */
const TAB_PARTS = {
  scan: ['M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2', 'M9 8h6v8H9z'],
  review: ['M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9', 'M9 11l3 3 8-8'],
  batch: ['M4 7v14h12', 'M8 3h11v16H8z'],
  search: ['M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4'],
} as const;

export type TabIconName = keyof typeof TAB_PARTS;

export function TabIcon({ name, strokeWidth, play }: { name: TabIconName; strokeWidth: number; play: number }) {
  return (
    <svg
      // A new key restarts the animation; 0 (never tapped) has none, so nothing moves on load.
      key={play}
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`tab-icon tab-icon-${name} flex-none ${play > 0 ? 'play' : ''}`}
    >
      {TAB_PARTS[name].map((d, i) => (
        <path key={i} className={`part-${i}`} d={d} pathLength={name === 'review' && i === 1 ? 1 : undefined} />
      ))}
    </svg>
  );
}
