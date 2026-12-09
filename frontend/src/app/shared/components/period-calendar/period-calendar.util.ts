import { FixtureCandidate } from '@core/models';
import { Competition } from '@core/models/enums';
import { localIsoDate } from '@shared/utils/fixture.util';
import { COMPETITION_ORDER } from '@shared/utils/match.util';

/** A calendar day in the viewer's timezone, `yyyy-MM-dd`. Compares correctly as a string. */
export type DayKey = string;

/** Both days included. */
export interface DayRange {
  start: DayKey;
  end: DayKey;
}

/**
 * The games of one round of one competition, as the calendar draws it: a block from its first
 * to its last game day. A matchday whose games sit far apart (a postponed game played weeks
 * later) splits into one block per cluster, so a stray game never stretches the block.
 */
export interface MatchdayBlock {
  key: string;
  competition: Competition;
  /** The competition's own round; null when the source did not say (then inferred). */
  matchday: number | null;
  start: DayKey;
  end: DayKey;
  /** Games per day, only for days that have games. */
  games: Record<DayKey, number>;
  total: number;
}

/** Days apart beyond which a matchday's games stop being one block. */
const CLUSTER_GAP_DAYS = 2;

function parseDay(day: DayKey): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: DayKey, n: number): DayKey {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return localIsoDate(d);
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: DayKey, b: DayKey): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/** 0 = Monday … 6 = Sunday: the calendar starts its weeks on Monday, like the fixture lists. */
export function weekdayIndex(day: DayKey): number {
  return (parseDay(day).getDay() + 6) % 7;
}

/** The day a fixture is played on, in the viewer's timezone. */
export function fixtureDay(f: Pick<FixtureCandidate, 'startsAt'>): DayKey {
  return localIsoDate(new Date(f.startsAt));
}

/** `yyyy-MM` of a day. */
export function monthOf(day: DayKey): string {
  return day.slice(0, 7);
}

export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return localIsoDate(new Date(y, m - 1 + n, 1)).slice(0, 7);
}

/** The days the month view shows: whole weeks, Monday first, covering the month. */
export function monthGrid(month: string): DayKey[] {
  const first = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const last = localIsoDate(new Date(y, m, 0));
  const start = addDays(first, -weekdayIndex(first));
  const end = addDays(last, 6 - weekdayIndex(last));
  const days: DayKey[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  return days;
}

/**
 * Groups fixtures into matchday blocks. The source's matchday number wins; fixtures without one
 * are grouped per competition in kickoff order, a new round starting when a club plays again.
 */
export function buildMatchdays(fixtures: readonly FixtureCandidate[]): MatchdayBlock[] {
  const byRound = new Map<
    string,
    { competition: Competition; matchday: number | null; fixtures: FixtureCandidate[] }
  >();
  const sorted = [...fixtures].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const inferred = new Map<Competition, { index: number; teams: Set<string> }>();

  for (const f of sorted) {
    let id: string;
    let matchday: number | null = null;
    if (f.competitionMatchday != null) {
      matchday = f.competitionMatchday;
      id = `${f.competition}:${matchday}`;
    } else {
      const run = inferred.get(f.competition) ?? { index: 0, teams: new Set<string>() };
      if (run.teams.has(f.homeTeamName) || run.teams.has(f.awayTeamName)) {
        run.index++;
        run.teams = new Set();
      }
      run.teams.add(f.homeTeamName);
      run.teams.add(f.awayTeamName);
      inferred.set(f.competition, run);
      id = `${f.competition}:?${run.index}`;
    }
    const group = byRound.get(id) ?? { competition: f.competition, matchday, fixtures: [] };
    group.fixtures.push(f);
    byRound.set(id, group);
  }

  const blocks: MatchdayBlock[] = [];
  for (const [id, group] of byRound) {
    const games: Record<DayKey, number> = {};
    for (const f of group.fixtures) {
      const day = fixtureDay(f);
      games[day] = (games[day] ?? 0) + 1;
    }
    const days = Object.keys(games).sort();
    let cluster: DayKey[] = [];
    const flush = () => {
      if (cluster.length === 0) return;
      const own: Record<DayKey, number> = {};
      for (const d of cluster) own[d] = games[d];
      blocks.push({
        key: `${id}@${cluster[0]}`,
        competition: group.competition,
        matchday: group.matchday,
        start: cluster[0],
        end: cluster[cluster.length - 1],
        games: own,
        total: cluster.reduce((sum, d) => sum + games[d], 0),
      });
      cluster = [];
    };
    for (const day of days) {
      if (cluster.length && daysBetween(cluster[cluster.length - 1], day) > CLUSTER_GAP_DAYS)
        flush();
      cluster.push(day);
    }
    flush();
  }

  return blocks.sort(
    (a, b) =>
      a.start.localeCompare(b.start) ||
      COMPETITION_ORDER.indexOf(a.competition) - COMPETITION_ORDER.indexOf(b.competition),
  );
}

/** The competitions the blocks cover, in the app's usual order: one calendar lane each. */
export function lanesOf(blocks: readonly MatchdayBlock[]): Competition[] {
  const present = new Set(blocks.map((b) => b.competition));
  return COMPETITION_ORDER.filter((c) => present.has(c));
}

export function blocksOn(blocks: readonly MatchdayBlock[], day: DayKey): MatchdayBlock[] {
  return blocks.filter((b) => b.start <= day && day <= b.end);
}

/** The block a lane draws on a day: the one with most games that day, when several overlap. */
export function laneBlock(
  blocks: readonly MatchdayBlock[],
  competition: Competition,
  day: DayKey,
): MatchdayBlock | null {
  let best: MatchdayBlock | null = null;
  for (const b of blocks) {
    if (b.competition !== competition || day < b.start || day > b.end) continue;
    if (!best || (b.games[day] ?? 0) > (best.games[day] ?? 0)) best = b;
  }
  return best;
}

export function overlaps(b: Pick<MatchdayBlock, 'start' | 'end'>, range: DayRange): boolean {
  return b.start <= range.end && b.end >= range.start;
}

/** Games of a block inside a range. */
export function gamesWithin(b: MatchdayBlock, range: DayRange): number {
  return Object.entries(b.games)
    .filter(([d]) => d >= range.start && d <= range.end)
    .reduce((sum, [, n]) => sum + n, 0);
}

/**
 * The whole span of the rounds played on a day, together with every round that overlaps that
 * span (a Championship midweek inside a Premier League midweek): the same grouping as
 * {@link suggestedWindows}. The day alone when it has no games.
 */
export function snap(
  blocks: readonly MatchdayBlock[],
  day: DayKey,
): DayRange & { blocks: MatchdayBlock[] } {
  let included = blocksOn(blocks, day);
  if (included.length === 0) return { start: day, end: day, blocks: [] };
  let range: DayRange = { start: day, end: day };
  for (;;) {
    range = included.reduce<DayRange>(
      (r, b) => ({
        start: b.start < r.start ? b.start : r.start,
        end: b.end > r.end ? b.end : r.end,
      }),
      range,
    );
    const next = blocks.filter((b) => overlaps(b, range));
    if (next.length === included.length) break;
    included = next;
  }
  return { ...range, blocks: included };
}

export interface PickResult {
  range: DayRange;
  /** True once the end is chosen: the next tap starts a new period. */
  complete: boolean;
  /** What the tap did, for the note under the calendar. */
  kind: 'first' | 'start' | 'end';
  /** The day tapped. */
  day: DayKey;
  /** The rounds the moved edge snapped to. */
  blocks: MatchdayBlock[];
}

/**
 * One tap on the calendar. The first tap takes the whole span of the rounds played that day
 * (Thursday of a Tuesday–Thursday matchday starts on Tuesday) and already suggests its end. The
 * second tap moves the start (before it) or the end (on or after it), snapped the same way.
 */
export function pickDay(
  blocks: readonly MatchdayBlock[],
  current: { range: DayRange | null; complete: boolean },
  day: DayKey,
): PickResult {
  const s = snap(blocks, day);
  if (!current.range || current.complete) {
    return {
      range: { start: s.start, end: s.end },
      complete: false,
      kind: 'first',
      day,
      blocks: s.blocks,
    };
  }
  if (day < current.range.start) {
    return {
      range: { start: s.start, end: current.range.end },
      complete: true,
      kind: 'start',
      day,
      blocks: s.blocks,
    };
  }
  return {
    range: { start: current.range.start, end: s.end },
    complete: true,
    kind: 'end',
    day,
    blocks: s.blocks,
  };
}

export interface PeriodWindow {
  range: DayRange;
  blocks: MatchdayBlock[];
  total: number;
}

/**
 * Ready-made periods: rounds that overlap in time merged into one window (a weekend, a
 * midweek), from `from` onward, earliest first.
 */
export function suggestedWindows(
  blocks: readonly MatchdayBlock[],
  from: DayKey,
  limit = 4,
): PeriodWindow[] {
  const windows: PeriodWindow[] = [];
  for (const b of blocks.filter((x) => x.start >= from)) {
    const last = windows[windows.length - 1];
    if (last && b.start <= last.range.end) {
      if (b.end > last.range.end) last.range.end = b.end;
      last.blocks.push(b);
      last.total += b.total;
    } else {
      windows.push({ range: { start: b.start, end: b.end }, blocks: [b], total: b.total });
    }
  }
  return windows.slice(0, limit);
}

export interface PeriodRound {
  block: MatchdayBlock;
  /** Games of the round inside the period. */
  within: number;
  /** Days of the round left out of the period (the round is cut when not empty). */
  outsideDays: DayKey[];
}

/** The rounds a period touches, each with how much of it falls inside. */
export function periodRounds(blocks: readonly MatchdayBlock[], range: DayRange): PeriodRound[] {
  return blocks
    .filter((b) => overlaps(b, range))
    .map((block) => ({
      block,
      within: gamesWithin(block, range),
      outsideDays: Object.keys(block.games)
        .filter((d) => d < range.start || d > range.end)
        .sort(),
    }));
}

/** The range grown to take a whole round in. */
export function includeBlock(range: DayRange, b: MatchdayBlock): DayRange {
  return {
    start: b.start < range.start ? b.start : range.start,
    end: b.end > range.end ? b.end : range.end,
  };
}

/**
 * The period a new round most likely wants: the first window of games after the last round
 * already created (and not before today). Null when the loaded fixtures have none.
 */
export function defaultPeriod(
  blocks: readonly MatchdayBlock[],
  lastRoundEnd: DayKey | null,
  today: DayKey,
): DayRange | null {
  const after = lastRoundEnd ? addDays(lastRoundEnd, 1) : today;
  const from = after > today ? after : today;
  return suggestedWindows(blocks, from, 1)[0]?.range ?? null;
}

/** A pool round already created, as the calendar marks it on its days. */
export interface RoundMarkerSource {
  number: number;
  part?: number;
  startDate?: string | null;
  endDate?: string | null;
}

/** Days covered by existing rounds → their short labels ("R9", "R10.2"). */
export function roundMarkers(rounds: readonly RoundMarkerSource[]): Map<DayKey, string[]> {
  const marks = new Map<DayKey, string[]>();
  for (const r of rounds) {
    if (!r.startDate || !r.endDate) continue;
    const label = r.part ? `R${r.number}.${r.part}` : `R${r.number}`;
    const end = r.endDate.slice(0, 10);
    let guard = 0;
    for (let d = r.startDate.slice(0, 10); d <= end && guard < 62; d = addDays(d, 1), guard++) {
      marks.set(d, [...(marks.get(d) ?? []), label]);
    }
  }
  return marks;
}

/** The latest end among existing rounds, `yyyy-MM-dd`, or null. */
export function lastRoundEnd(rounds: readonly RoundMarkerSource[]): DayKey | null {
  return rounds.reduce<DayKey | null>((max, r) => {
    const end = r.endDate?.slice(0, 10) ?? null;
    return end && (!max || end > max) ? end : max;
  }, null);
}
