import { describe, expect, it } from 'vitest';
import { groupMatchesByDay, localDayKey } from './predictions.util';

/** An instant built from local wall-clock parts, so the specs hold in any timezone. */
const local = (day: number, hour: number, minute = 0) =>
  new Date(2026, 7, day, hour, minute).toISOString();

const match = (id: string, startsAt: string) => ({ id, startsAt });

describe('localDayKey', () => {
  it('reads the calendar day in the local timezone', () => {
    expect(localDayKey(local(15, 0, 1))).toBe('2026-08-15');
    expect(localDayKey(local(15, 23, 59))).toBe('2026-08-15');
    expect(localDayKey(new Date(2026, 0, 5, 12).toISOString())).toBe('2026-01-05');
  });
});

describe('groupMatchesByDay', () => {
  it('returns nothing for an empty round', () => {
    expect(groupMatchesByDay([])).toEqual([]);
  });

  it('puts matches of the same day in one group', () => {
    const groups = groupMatchesByDay([
      match('a', local(15, 11, 30)),
      match('b', local(15, 16)),
      match('c', local(16, 13)),
    ]);

    expect(groups.map((g) => g.day)).toEqual(['2026-08-15', '2026-08-16']);
    expect(groups[0].entries.map((e) => e.match.id)).toEqual(['a', 'b']);
    expect(groups[1].entries.map((e) => e.match.id)).toEqual(['c']);
  });

  it('heads each day with the kickoff of its first match', () => {
    const first = local(15, 16);
    const groups = groupMatchesByDay([match('a', first), match('b', local(15, 11))]);

    expect(groups[0].startsAt).toBe(first);
  });

  it('preserves the given order and each match index', () => {
    // The round's own order wins over the clock, and a day met again later joins its group.
    const groups = groupMatchesByDay([
      match('a', local(16, 16)),
      match('b', local(15, 20)),
      match('c', local(16, 11)),
      match('d', local(15, 12)),
    ]);

    expect(groups.map((g) => g.day)).toEqual(['2026-08-16', '2026-08-15']);
    expect(groups[0].entries).toEqual([
      { match: match('a', local(16, 16)), index: 0 },
      { match: match('c', local(16, 11)), index: 2 },
    ]);
    expect(groups[1].entries.map((e) => e.index)).toEqual([1, 3]);
  });

  it('splits at local midnight, not at the UTC date', () => {
    const groups = groupMatchesByDay([
      match('late', local(15, 23, 59)),
      match('early', local(16, 0, 1)),
    ]);

    expect(groups.map((g) => g.day)).toEqual(['2026-08-15', '2026-08-16']);
    expect(groups.map((g) => g.entries.length)).toEqual([1, 1]);
  });

  it('groups by the day function it is given', () => {
    const utcDay = (iso: string) => iso.slice(0, 10);
    const groups = groupMatchesByDay(
      [match('a', '2026-08-15T23:30:00Z'), match('b', '2026-08-16T00:30:00Z')],
      utcDay,
    );

    expect(groups.map((g) => g.day)).toEqual(['2026-08-15', '2026-08-16']);
  });
});
