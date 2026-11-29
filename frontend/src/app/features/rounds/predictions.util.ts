/** A match together with its position in the list it came from (its form-control index). */
export interface DayEntry<T> {
  match: T;
  index: number;
}

/** The matches of one calendar day, in the order they were given. */
export interface DayGroup<T> {
  /** Calendar day in the viewer's timezone, as `yyyy-MM-dd`. */
  day: string;
  /** Kickoff of the day's first match — what the day header formats. */
  startsAt: string;
  entries: DayEntry<T>[];
}

/** The calendar day of an instant in the viewer's own timezone, as `yyyy-MM-dd`. */
export function localDayKey(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Splits a round's matches into one group per calendar day. Days come out in the order
 * their first match appears and each day keeps its matches in the given order, so the
 * list reads exactly like the flat one, only with day headers. Every entry carries the
 * match's index in the original list, which is what addresses its score controls.
 */
export function groupMatchesByDay<T extends { startsAt: string }>(
  matches: readonly T[],
  dayOf: (iso: string) => string = localDayKey,
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  const byDay = new Map<string, DayGroup<T>>();
  matches.forEach((match, index) => {
    const day = dayOf(match.startsAt);
    let group = byDay.get(day);
    if (!group) {
      group = { day, startsAt: match.startsAt, entries: [] };
      byDay.set(day, group);
      groups.push(group);
    }
    group.entries.push({ match, index });
  });
  return groups;
}
