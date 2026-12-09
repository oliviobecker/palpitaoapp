import { FixtureCandidate } from '@core/models';
import { Competition, MatchPhase } from '@core/models/enums';
import { mixedMatchdays } from '@shared/utils/match.util';
import {
  addDays,
  buildMatchdays,
  daysBetween,
  defaultPeriod,
  includeBlock,
  lanesOf,
  laneBlock,
  lastRoundEnd,
  monthGrid,
  periodRounds,
  pickDay,
  roundMarkers,
  shiftMonth,
  snap,
  suggestedWindows,
  weekdayIndex,
} from './period-calendar.util';

let seq = 0;
/** Noon UTC keeps the fixture on the same calendar day in any timezone the tests run in. */
function fx(
  competition: Competition,
  day: string,
  home: string,
  away: string,
  matchday: number | null = null,
): FixtureCandidate {
  return {
    externalId: `f${++seq}`,
    competition,
    phase: MatchPhase.Regular,
    competitionMatchday: matchday,
    homeTeamName: home,
    awayTeamName: away,
    startsAt: `${day}T12:00:00Z`,
    source: 'OneFootball',
    isClassicMatch: false,
    suggestedMultiplier: 1,
    isAlreadyAddedToRound: false,
  };
}

const PL = Competition.PremierLeague;
const CH = Competition.Championship;
const L1 = Competition.LeagueOne;

/**
 * December 2026 (the 1st is a Tuesday): PL 15 Sat 12 – Mon 14, PL 16 midweek Tue 15 – Thu 17,
 * Championship 21 Tue 15 – Wed 16, PL 17 Sat 19 – Sun 20, League One 20 Sat 19.
 */
const december = [
  fx(PL, '2026-12-12', 'Arsenal', 'Chelsea', 15),
  fx(PL, '2026-12-13', 'Everton', 'Fulham', 15),
  fx(PL, '2026-12-14', 'Brentford', 'Burnley', 15),
  fx(PL, '2026-12-15', 'Chelsea', 'Everton', 16),
  fx(PL, '2026-12-17', 'Arsenal', 'Fulham', 16),
  fx(CH, '2026-12-15', 'Leeds', 'Hull', 21),
  fx(CH, '2026-12-16', 'Millwall', 'Stoke', 21),
  fx(PL, '2026-12-19', 'Arsenal', 'Everton', 17),
  fx(PL, '2026-12-20', 'Chelsea', 'Burnley', 17),
  fx(L1, '2026-12-19', 'Luton', 'Reading', 20),
];

describe('period-calendar util', () => {
  describe('days', () => {
    it('adds days across months and measures the gap', () => {
      expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
      expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
      expect(daysBetween('2026-12-12', '2026-12-15')).toBe(3);
      expect(daysBetween('2026-12-15', '2026-12-12')).toBe(-3);
    });

    it('counts weeks from Monday', () => {
      expect(weekdayIndex('2026-12-14')).toBe(0); // Monday
      expect(weekdayIndex('2026-12-13')).toBe(6); // Sunday
    });

    it('lays a month out in whole Monday-first weeks', () => {
      const grid = monthGrid('2026-12');
      expect(grid[0]).toBe('2026-11-30');
      expect(grid.at(-1)).toBe('2027-01-03');
      expect(grid.length % 7).toBe(0);
      expect(shiftMonth('2026-12', 1)).toBe('2027-01');
      expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    });
  });

  describe('buildMatchdays', () => {
    it('makes one block per competition round, from its first to its last game day', () => {
      const blocks = buildMatchdays(december);
      const pl16 = blocks.find((b) => b.competition === PL && b.matchday === 16)!;
      expect(pl16).toMatchObject({ start: '2026-12-15', end: '2026-12-17', total: 2 });
      expect(pl16.games).toEqual({ '2026-12-15': 1, '2026-12-17': 1 });
      expect(lanesOf(blocks)).toEqual([PL, CH, L1]);
    });

    it('splits a round whose postponed game is played weeks later', () => {
      const blocks = buildMatchdays([
        fx(PL, '2026-12-12', 'Arsenal', 'Chelsea', 15),
        fx(PL, '2026-12-13', 'Everton', 'Fulham', 15),
        fx(PL, '2027-01-06', 'Brentford', 'Burnley', 15),
      ]);
      expect(blocks.map((b) => [b.start, b.end])).toEqual([
        ['2026-12-12', '2026-12-13'],
        ['2027-01-06', '2027-01-06'],
      ]);
    });

    it('infers rounds when the source gives no number: a club playing again opens the next', () => {
      const blocks = buildMatchdays([
        fx(CH, '2026-12-12', 'Leeds', 'Hull'),
        fx(CH, '2026-12-13', 'Stoke', 'Millwall'),
        fx(CH, '2026-12-15', 'Hull', 'Stoke'),
      ]);
      expect(blocks.map((b) => [b.matchday, b.start, b.end])).toEqual([
        [null, '2026-12-12', '2026-12-13'],
        [null, '2026-12-15', '2026-12-15'],
      ]);
    });

    it('draws the lane with the busiest block when two overlap', () => {
      const blocks = buildMatchdays([
        fx(PL, '2026-12-15', 'Chelsea', 'Everton', 16),
        fx(PL, '2026-12-16', 'Arsenal', 'Fulham', 16),
        fx(PL, '2026-12-16', 'Leeds', 'Spurs', 16),
        fx(PL, '2026-12-16', 'Brentford', 'Burnley', 14),
      ]);
      expect(laneBlock(blocks, PL, '2026-12-16')?.matchday).toBe(16);
      expect(laneBlock(blocks, CH, '2026-12-16')).toBeNull();
    });
  });

  describe('picking days', () => {
    const blocks = buildMatchdays(december);

    it('a Thursday tap starts on Tuesday, where PL 16 and Championship 21 begin', () => {
      const pick = pickDay(blocks, { range: null, complete: true }, '2026-12-17');
      expect(pick.range).toEqual({ start: '2026-12-15', end: '2026-12-17' });
      expect(pick.complete).toBe(false);
      expect(pick.blocks.map((b) => `${b.competition}${b.matchday}`)).toEqual([
        'PremierLeague16',
        'Championship21',
      ]);
    });

    it('a Sunday tap suggests the end where that round ends', () => {
      const pick = pickDay(blocks, { range: null, complete: true }, '2026-12-13');
      expect(pick.range).toEqual({ start: '2026-12-12', end: '2026-12-14' });
    });

    it('a day without games is a period of its own', () => {
      expect(snap(blocks, '2026-12-18')).toMatchObject({ start: '2026-12-18', end: '2026-12-18' });
    });

    it('the second tap moves the end, snapped to the rounds of that day', () => {
      const first = pickDay(blocks, { range: null, complete: true }, '2026-12-13');
      const second = pickDay(blocks, first, '2026-12-16');
      expect(second).toMatchObject({
        range: { start: '2026-12-12', end: '2026-12-17' },
        complete: true,
        kind: 'end',
      });
    });

    it('a second tap before the start moves the start', () => {
      const first = pickDay(blocks, { range: null, complete: true }, '2026-12-19');
      const second = pickDay(blocks, first, '2026-12-16');
      expect(second.range).toEqual({ start: '2026-12-15', end: '2026-12-20' });
      expect(second.kind).toBe('start');
    });

    it('a tap after a complete period starts a new one', () => {
      const pick = pickDay(
        blocks,
        { range: { start: '2026-12-12', end: '2026-12-14' }, complete: true },
        '2026-12-19',
      );
      expect(pick).toMatchObject({
        range: { start: '2026-12-19', end: '2026-12-20' },
        kind: 'first',
      });
    });
  });

  describe('windows and cut rounds', () => {
    const blocks = buildMatchdays(december);

    it('merges rounds that overlap into a weekend or a midweek', () => {
      const windows = suggestedWindows(blocks, '2026-12-10');
      expect(windows.map((w) => [w.range.start, w.range.end, w.total])).toEqual([
        ['2026-12-12', '2026-12-14', 3],
        ['2026-12-15', '2026-12-17', 4],
        ['2026-12-19', '2026-12-20', 3],
      ]);
    });

    it('flags a round the period cuts, and grows to take it whole', () => {
      const range = { start: '2026-12-12', end: '2026-12-13' };
      const rounds = periodRounds(blocks, range);
      expect(rounds).toHaveLength(1);
      expect(rounds[0]).toMatchObject({ within: 2, outsideDays: ['2026-12-14'] });
      expect(includeBlock(range, rounds[0].block)).toEqual({
        start: '2026-12-12',
        end: '2026-12-14',
      });
    });

    it('defaults to the first window after the last round, never before today', () => {
      expect(defaultPeriod(blocks, '2026-12-14', '2026-12-09')).toEqual({
        start: '2026-12-15',
        end: '2026-12-17',
      });
      expect(defaultPeriod(blocks, null, '2026-12-18')).toEqual({
        start: '2026-12-19',
        end: '2026-12-20',
      });
      expect(defaultPeriod([], null, '2026-12-18')).toBeNull();
    });
  });

  describe('existing rounds', () => {
    const rounds = [
      { number: 9, startDate: '2026-12-05T00:00:00Z', endDate: '2026-12-07T23:59:59Z' },
      { number: 9, part: 2, startDate: '2026-12-07T00:00:00Z', endDate: '2026-12-08T23:59:59Z' },
      { number: 1, startDate: null, endDate: null },
    ];

    it('marks the days each round covers', () => {
      const marks = roundMarkers(rounds);
      expect(marks.get('2026-12-05')).toEqual(['R9']);
      expect(marks.get('2026-12-07')).toEqual(['R9', 'R9.2']);
      expect(marks.has('2026-12-09')).toBe(false);
    });

    it('knows where the last one ends', () => {
      expect(lastRoundEnd(rounds)).toBe('2026-12-08');
      expect(lastRoundEnd([])).toBeNull();
    });
  });

  describe('mixedMatchdays', () => {
    it('names the competitions picked from more than one round', () => {
      expect(
        mixedMatchdays([
          { competition: PL, competitionMatchday: 16 },
          { competition: PL, competitionMatchday: 17 },
          { competition: CH, competitionMatchday: 21 },
          { competition: CH, competitionMatchday: null },
        ]),
      ).toEqual([{ competition: PL, matchdays: [16, 17] }]);
    });
  });
});
