/** Milestones worth a small celebration: 25, 50, then every 100. */
export function milestoneCrossed(before: number, after: number): number | null {
  if (after <= before) return null;
  let hit: number | null = null;
  for (const mark of [25, 50]) if (before < mark && after >= mark) hit = mark;
  const hundred = Math.floor(after / 100) * 100;
  if (hundred >= 100 && before < hundred) hit = hundred;
  return hit;
}
