/** Comparing set codes as OCR reads them. Shared by the games whose cards print one. */

/** OCR confusions between set-code characters, which mix letters and digits. */
const LOOKALIKE: readonly string[] = ['0OQD', '1IL', '5S', '8B', '2Z', '6G', 'UV', 'MN', 'CG', 'EF', 'HN'];
const lookalike = (a: string, b: string) => LOOKALIKE.some((group) => group.includes(a) && group.includes(b));

/** Edit distance between two set codes, where look-alike characters cost a third. */
export function setCodeDistance(read: string, actual: string): number {
  const a = read.toUpperCase();
  const b = actual.toUpperCase();
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : lookalike(a[i - 1]!, b[j - 1]!) ? 0.34 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + same);
    }
  }
  return d[a.length]![b.length]!;
}
