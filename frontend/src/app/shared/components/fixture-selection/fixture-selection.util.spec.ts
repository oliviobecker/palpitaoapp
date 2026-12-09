import { describe, expect, it } from 'vitest';
import { FixtureCandidate } from '@core/models';
import { Competition, MatchPhase } from '@core/models/enums';
import {
  filterFixtures,
  groupFixturesByDay,
  isLockedElsewhere,
  matchdayOptions,
  mixedMatchdaysLabel,
  matchdayValue,
} from './fixture-selection.util';

function fixture(partial: Partial<FixtureCandidate>): FixtureCandidate {
  return {
    externalId: partial.externalId ?? 'x',
    competition: partial.competition ?? Competition.PremierLeague,
    phase: MatchPhase.Regular,
    competitionMatchday: partial.competitionMatchday ?? null,
    homeTeamName: partial.homeTeamName ?? 'Liverpool',
    awayTeamName: partial.awayTeamName ?? 'Everton',
    startsAt: partial.startsAt ?? '2026-12-13T15:00:00Z',
    source: 'OneFootball',
    isClassicMatch: false,
    suggestedMultiplier: 1,
    isAlreadyAddedToRound: false,
  };
}

const pl15 = fixture({ externalId: 'a', competitionMatchday: 15, homeTeamName: 'Liverpool' });
const pl16 = fixture({ externalId: 'b', competitionMatchday: 16, homeTeamName: 'Brentford' });
const ch21 = fixture({
  externalId: 'c',
  competition: Competition.Championship,
  competitionMatchday: 21,
  homeTeamName: 'Leeds United',
});
const unknown = fixture({ externalId: 'd', homeTeamName: 'Chelsea' });

describe('fixture-selection.util', () => {
  it('keys a fixture by competition and round, or nothing without a round', () => {
    expect(matchdayValue(pl15)).toBe('PremierLeague:15');
    expect(matchdayValue(unknown)).toBeNull();
  });

  it('offers each competition round once, in order, scoped to the chosen competition', () => {
    const all = matchdayOptions([ch21, pl16, pl15, pl15, unknown]);
    expect(all.map((o) => o.value)).toEqual([
      'PremierLeague:15',
      'PremierLeague:16',
      'Championship:21',
    ]);
    expect(matchdayOptions([ch21, pl16, pl15], Competition.Championship)).toEqual([
      { value: 'Championship:21', competition: Competition.Championship, matchday: 21 },
    ]);
    expect(matchdayOptions([unknown])).toEqual([]);
  });

  it('filters by competition, round and team together', () => {
    const list = [pl15, pl16, ch21, unknown];
    const none = { competition: '', matchday: '', team: '' };

    expect(filterFixtures(list, none)).toHaveLength(4);
    expect(filterFixtures(list, { ...none, matchday: 'PremierLeague:16' })).toEqual([pl16]);
    expect(filterFixtures(list, { ...none, competition: Competition.Championship })).toEqual([
      ch21,
    ]);
    expect(filterFixtures(list, { ...none, team: ' leeds ' })).toEqual([ch21]);
  });

  it('groups by the viewer’s calendar day, earliest first', () => {
    const later = fixture({ externalId: 'e', startsAt: '2026-12-20T15:00:00Z' });
    const groups = groupFixturesByDay([later, pl15, pl16]);

    expect(groups.map((g) => g.fixtures.map((f) => f.externalId))).toEqual([['a', 'b'], ['e']]);
    expect(groups[0].startsAt).toBe(pl15.startsAt);
  });
});

describe('mixed rounds and matches held elsewhere', () => {
  const wording = {
    cupRound: (n: number) => `${n}ª fase`,
    list: (items: string[]) => new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(items),
  };

  it('names only the competitions that mix rounds', () => {
    expect(mixedMatchdaysLabel([pl15, pl16, ch21], wording)).toBe('Premier League 15 e 16');
    expect(mixedMatchdaysLabel([pl15, ch21], wording)).toBe('');
    // A match whose round is unknown mixes nothing.
    expect(mixedMatchdaysLabel([pl15, fixture({ externalId: 'z' })], wording)).toBe('');
  });

  it('locks a fixture another round of the season holds', () => {
    expect(isLockedElsewhere({ existingRoundNumber: 9 })).toBe(true);
    expect(isLockedElsewhere({ existingRoundNumber: null })).toBe(false);
    expect(isLockedElsewhere({})).toBe(false);
  });
});
