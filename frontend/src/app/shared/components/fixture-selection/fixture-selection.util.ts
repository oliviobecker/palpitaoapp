import { FixtureCandidate } from '@core/models';
import { Competition } from '@core/models/enums';
import { localIsoDate } from '@shared/utils/fixture.util';
import {
  COMPETITION_ORDER,
  MatchdayCarrier,
  MatchdayWording,
  formatCompetitionMatchdays,
  mixedMatchdays,
} from '@shared/utils/match.util';

/** One entry of the "which round of the competition" filter. */
export interface MatchdayOption {
  /** `Competition:matchday`, e.g. `PremierLeague:15` — what the filter holds. */
  value: string;
  competition: Competition;
  matchday: number;
}

/** The fixtures of one calendar day, in the given order. */
export interface FixtureDay {
  /** The day in the viewer's timezone, as `yyyy-MM-dd`. */
  day: string;
  /** Kickoff of the day's first fixture — what the day header formats. */
  startsAt: string;
  fixtures: FixtureCandidate[];
}

/** What the picker narrows the searched fixtures by; empty strings filter nothing. */
export interface FixtureFilters {
  competition: string;
  matchday: string;
  team: string;
}

/** The filter value of a fixture's competition round, or null when the source did not say. */
export function matchdayValue(f: {
  competition: Competition;
  competitionMatchday?: number | null;
}): string | null {
  return f.competitionMatchday == null ? null : `${f.competition}:${f.competitionMatchday}`;
}

/**
 * The competition rounds the searched fixtures cover, for the filter: one per (competition,
 * round) pair, competitions in the app's usual order and rounds ascending. With a competition
 * chosen, only its rounds are offered.
 */
export function matchdayOptions(
  fixtures: readonly FixtureCandidate[],
  competition = '',
): MatchdayOption[] {
  const seen = new Map<string, MatchdayOption>();
  for (const f of fixtures) {
    const value = matchdayValue(f);
    if (value === null || (competition && f.competition !== competition) || seen.has(value)) {
      continue;
    }
    seen.set(value, { value, competition: f.competition, matchday: f.competitionMatchday! });
  }
  return [...seen.values()].sort(
    (a, b) =>
      COMPETITION_ORDER.indexOf(a.competition) - COMPETITION_ORDER.indexOf(b.competition) ||
      a.matchday - b.matchday,
  );
}

/** True when another round of the season already holds the fixture: it can't be picked. */
export function isLockedElsewhere(f: Pick<FixtureCandidate, 'existingRoundNumber'>): boolean {
  return f.existingRoundNumber != null;
}

/**
 * The rounds of the competitions a set of matches mixes — "Premier League 16 e 17" — worded for
 * the warning and the confirmation; empty when every competition sticks to one round.
 */
export function mixedMatchdaysLabel(
  matches: readonly MatchdayCarrier[],
  wording: MatchdayWording,
): string {
  const mixed = new Set(mixedMatchdays(matches).map((g) => g.competition));
  return mixed.size === 0
    ? ''
    : formatCompetitionMatchdays(
        matches.filter((m) => mixed.has(m.competition)),
        wording,
      );
}

/** The fixtures that pass every filter set. */
export function filterFixtures(
  fixtures: readonly FixtureCandidate[],
  filters: FixtureFilters,
): FixtureCandidate[] {
  const team = filters.team.trim().toLowerCase();
  return fixtures.filter(
    (f) =>
      (!filters.competition || f.competition === filters.competition) &&
      (!filters.matchday || matchdayValue(f) === filters.matchday) &&
      (!team ||
        f.homeTeamName.toLowerCase().includes(team) ||
        f.awayTeamName.toLowerCase().includes(team)),
  );
}

/**
 * Splits fixtures into calendar days in the viewer's timezone, earliest day first: a match
 * kicking off at 22:00 in Brasília is that evening's, not the next UTC day's.
 */
export function groupFixturesByDay(fixtures: readonly FixtureCandidate[]): FixtureDay[] {
  const byDay = new Map<string, FixtureDay>();
  for (const f of fixtures) {
    const day = localIsoDate(new Date(f.startsAt));
    const group = byDay.get(day);
    if (group) {
      group.fixtures.push(f);
    } else {
      byDay.set(day, { day, startsAt: f.startsAt, fixtures: [f] });
    }
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}
