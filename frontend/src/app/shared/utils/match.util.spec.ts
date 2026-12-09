import { describe, expect, it } from 'vitest';
import { Competition, MatchPhase, TournamentType } from '@core/models/enums';
import { RoundMatch, ScoringConfig } from '@core/models';
import {
  competitionMatchdays,
  computeMultiplier,
  formatCompetitionMatchdays,
  isClassic,
  listInLocale,
  matchdayKey,
} from './match.util';

describe('match.util — the competition’s own round', () => {
  const pl = Competition.PremierLeague;
  const ch = Competition.Championship;
  const fa = Competition.FACup;

  it('words a cup round apart from a league matchday', () => {
    expect(matchdayKey(pl)).toBe('matchday.league');
    expect(matchdayKey(Competition.LeagueOne)).toBe('matchday.league');
    expect(matchdayKey(fa)).toBe('matchday.cup');
  });

  it('groups the distinct rounds per competition, in the usual competition order', () => {
    const groups = competitionMatchdays([
      { competition: ch, competitionMatchday: 21 },
      { competition: pl, competitionMatchday: 16 },
      { competition: pl, competitionMatchday: 15 },
      { competition: pl, competitionMatchday: 15 },
      { competition: Competition.LeagueOne, competitionMatchday: null },
      { competition: fa },
    ]);

    expect(groups).toEqual([
      { competition: pl, matchdays: [15, 16] },
      { competition: ch, matchdays: [21] },
    ]);
  });

  it('formats a summary line, empty when no round is known', () => {
    const wording = {
      cupRound: (n: number) => `${n}ª fase`,
      list: (items: string[]) => listInLocale(items, 'pt-BR'),
    };
    expect(
      formatCompetitionMatchdays(
        [
          { competition: fa, competitionMatchday: 3 },
          { competition: pl, competitionMatchday: 16 },
          { competition: pl, competitionMatchday: 15 },
        ],
        wording,
      ),
    ).toBe('Premier League 15 e 16 · FA Cup 3ª fase');
    expect(formatCompetitionMatchdays([{ competition: pl }], wording)).toBe('');
  });

  it('lists in the given locale', () => {
    expect(listInLocale(['15', '16', '17'], 'pt-BR')).toBe('15, 16 e 17');
    expect(listInLocale(['15', '16'], 'en-US')).toBe('15 and 16');
  });
});

function match(partial: Partial<RoundMatch>): RoundMatch {
  return {
    id: 'm',
    roundId: 'r',
    competition: Competition.FifaWorldCup,
    phase: MatchPhase.WorldCupGroupStage,
    homeTeamId: 'h',
    homeTeamName: 'Brazil',
    awayTeamId: 'a',
    awayTeamName: 'Scotland',
    startsAt: '2026-06-24T22:00:00Z',
    order: 0,
    isFinished: false,
    ...partial,
  };
}

describe('match.util — FIFA World Cup multipliers', () => {
  it('applies the phase multiplier (group x1, R32/R16 x2, quarters+ x3)', () => {
    expect(computeMultiplier(match({ phase: MatchPhase.WorldCupGroupStage }))).toBe(1);
    expect(computeMultiplier(match({ phase: MatchPhase.WorldCupRoundOf32 }))).toBe(2);
    expect(computeMultiplier(match({ phase: MatchPhase.WorldCupRoundOf16 }))).toBe(2);
    expect(computeMultiplier(match({ phase: MatchPhase.WorldCupQuarterFinal }))).toBe(3);
    expect(computeMultiplier(match({ phase: MatchPhase.WorldCupFinal }))).toBe(3);
  });

  it('doubles knockout classics between two world champions', () => {
    const champs = { homeTeamName: 'Brazil', awayTeamName: 'Germany' };
    // Group stage classics are NOT doubled.
    expect(computeMultiplier(match({ ...champs, phase: MatchPhase.WorldCupGroupStage }))).toBe(1);
    // R32 classic: x2 -> x4; quarter classic: x3 -> x6.
    expect(computeMultiplier(match({ ...champs, phase: MatchPhase.WorldCupRoundOf32 }))).toBe(4);
    expect(computeMultiplier(match({ ...champs, phase: MatchPhase.WorldCupQuarterFinal }))).toBe(6);
    // Non-champion opponent -> no doubling.
    expect(
      computeMultiplier(
        match({
          homeTeamName: 'Brazil',
          awayTeamName: 'Japan',
          phase: MatchPhase.WorldCupQuarterFinal,
        }),
      ),
    ).toBe(3);
  });

  it('flags World Cup classics only in the knockout', () => {
    const champs = { homeTeamName: 'Spain', awayTeamName: 'Uruguay' };
    expect(isClassic(match({ ...champs, phase: MatchPhase.WorldCupFinal }))).toBe(true);
    expect(isClassic(match({ ...champs, phase: MatchPhase.WorldCupGroupStage }))).toBe(false);
  });

  it('honours the manual multiplier override', () => {
    expect(
      computeMultiplier(
        match({ phase: MatchPhase.WorldCupGroupStage, manualMultiplierOverride: 5 }),
      ),
    ).toBe(5);
  });
});

describe('match.util — config-driven multipliers', () => {
  const config: ScoringConfig = {
    seasonId: 's',
    seasonName: 'Test',
    tournamentType: TournamentType.PalpitaoEngland,
    hasScoredRounds: false,
    basePoints: { columnOnly: 1, traditional: 3, medium: 5, uncommon: 7, extraUncommon: 10 },
    rules: {
      flavioFromRound: 16,
      absenceFromRound: 1,
      absencePenaltyPoints: 20,
      absenceEliminationCount: 5,
    },
    scoreEntries: [],
    multiplierRules: [
      // Custom: Premier League classic is x5 (vs default x2).
      {
        competition: Competition.PremierLeague,
        phase: MatchPhase.Regular,
        multiplier: 1,
        classicMultiplier: 5,
      },
    ],
    teams: [
      {
        teamId: 'h',
        name: 'Arsenal',
        shortName: 'ARS',
        isClassic: true,
        classicCompetition: Competition.PremierLeague,
      },
      {
        teamId: 'a',
        name: 'Chelsea',
        shortName: 'CHE',
        isClassic: true,
        classicCompetition: Competition.PremierLeague,
      },
      {
        teamId: 'w',
        name: 'West Ham United',
        shortName: 'WHU',
        isClassic: true,
        classicCompetition: Competition.Championship,
      },
    ],
  };

  const plMatch = (over: Partial<RoundMatch> = {}): RoundMatch =>
    match({ competition: Competition.PremierLeague, phase: MatchPhase.Regular, ...over });

  it('uses the season config table when provided', () => {
    // Both teams classic-eligible by id -> custom classic multiplier.
    expect(computeMultiplier(plMatch(), config)).toBe(5);
    expect(isClassic(plMatch(), config)).toBe(true);
  });

  it('uses the normal multiplier when a team is not classic-eligible', () => {
    expect(computeMultiplier(plMatch({ awayTeamId: 'other' }), config)).toBe(1);
    expect(isClassic(plMatch({ awayTeamId: 'other' }), config)).toBe(false);
  });

  it('does not pair teams from different classic groups', () => {
    // Arsenal (Premier League group) x West Ham (Championship group): both are classic
    // teams, but not with each other.
    const crossGroup = plMatch({ awayTeamId: 'w' });
    expect(isClassic(crossGroup, config)).toBe(false);
    expect(computeMultiplier(crossGroup, config)).toBe(1);
  });

  it('falls back to defaults when no config is given', () => {
    // Default Premier League classic is x2 (Arsenal x Chelsea by name).
    expect(computeMultiplier(plMatch({ homeTeamName: 'Arsenal', awayTeamName: 'Chelsea' }))).toBe(
      2,
    );
  });
});

describe('match.util — Championship classics (default rules)', () => {
  const englandMatch = (over: Partial<RoundMatch> = {}): RoundMatch =>
    match({
      competition: Competition.Championship,
      phase: MatchPhase.Regular,
      homeTeamName: 'Millwall',
      awayTeamName: 'West Ham United',
      ...over,
    });

  it('doubles a Championship derby', () => {
    expect(isClassic(englandMatch())).toBe(true);
    expect(computeMultiplier(englandMatch())).toBe(2);
  });

  it('leaves a plain Championship match at x1', () => {
    const plain = englandMatch({ awayTeamName: 'Norwich City' });
    expect(isClassic(plain)).toBe(false);
    expect(computeMultiplier(plain)).toBe(1);
  });

  it('doubles the same pair in the FA Cup', () => {
    // The group decides the pair; the competition decides the multiplier row.
    expect(computeMultiplier(englandMatch({ competition: Competition.FACup }))).toBe(2);
  });

  it('never pairs a Championship rival with a Big Seven club', () => {
    const crossGroup = englandMatch({ competition: Competition.FACup, awayTeamName: 'Arsenal' });
    expect(isClassic(crossGroup)).toBe(false);
    expect(computeMultiplier(crossGroup)).toBe(1);
  });

  it('keeps the phase multiplier in the playoffs (no stacking)', () => {
    expect(computeMultiplier(englandMatch({ phase: MatchPhase.PlayoffFinal }))).toBe(2);
  });
});
