/**
 * Reads what the admin typed as a match's competition round: blank clears it (null), a whole
 * number from 1 to 99 sets it, and anything else is rejected (undefined).
 */
export function parseMatchday(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!/^\d{1,2}$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  return n >= 1 && n <= 99 ? n : undefined;
}
