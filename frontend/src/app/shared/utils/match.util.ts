import { Competition, MatchPhase } from '@core/models/enums';
import { RoundMatch, ScoringConfig } from '@core/models';

/** Big Seven clubs of the season (used to mirror the backend multiplier rules). */
export const BIG_SEVEN = new Set<string>([
  'Arsenal',
  'Chelsea',
  'Liverpool',
  'Manchester City',
  'Manchester United',
  'Newcastle',
  'Tottenham',
]);

export function isBigSeven(teamName: string): boolean {
  return BIG_SEVEN.has(teamName);
}

/** The Championship classic pair — the second classic group of the England certame. */
export const CHAMPIONSHIP_CLASSICS = new Set<string>(['Millwall', 'West Ham United']);

/**
 * Both teams belong to the same classic group. The group, not the match's competition,
 * decides the pair: a Championship pair also counts in the FA Cup, while a team from each
 * group never pairs.
 */
function isClassicPairByName(match: RoundMatch): boolean {
  const home = match.homeTeamName;
  const away = match.awayTeamName;
  return (
    (isBigSeven(home) && isBigSeven(away)) ||
    (CHAMPIONSHIP_CLASSICS.has(home) && CHAMPIONSHIP_CLASSICS.has(away))
  );
}

/** World champion national teams (WorldCupTitles > 0), by name — mirrors the seed. */
export const WORLD_CHAMPIONS = new Set<string>([
  'Brazil',
  'Germany',
  'Argentina',
  'France',
  'Uruguay',
  'Spain',
  'England',
]);

export function isWorldChampion(teamName: string): boolean {
  return WORLD_CHAMPIONS.has(teamName);
}

/** World Cup knockout phases (Round of 32 onward) — where classics double. */
function isWorldCupKnockout(phase: MatchPhase): boolean {
  switch (phase) {
    case MatchPhase.WorldCupRoundOf32:
    case MatchPhase.WorldCupRoundOf16:
    case MatchPhase.WorldCupQuarterFinal:
    case MatchPhase.WorldCupSemiFinal:
    case MatchPhase.WorldCupThirdPlace:
    case MatchPhase.WorldCupFinal:
      return true;
    default:
      return false;
  }
}

function worldCupPhaseMultiplier(phase: MatchPhase): number {
  switch (phase) {
    case MatchPhase.WorldCupGroupStage:
      return 1;
    case MatchPhase.WorldCupRoundOf32:
    case MatchPhase.WorldCupRoundOf16:
      return 2;
    case MatchPhase.WorldCupQuarterFinal:
    case MatchPhase.WorldCupSemiFinal:
    case MatchPhase.WorldCupThirdPlace:
    case MatchPhase.WorldCupFinal:
      return 3;
    default:
      return 1;
  }
}

/**
 * Effective multiplier of a match, mirroring the backend scoring rules (match DTOs do
 * not carry the computed multiplier before scoring). When a season `config` is supplied
 * the per-season ruleset is used; otherwise it falls back to the historical defaults.
 */
export function computeMultiplier(match: RoundMatch, config?: ScoringConfig | null): number {
  if (match.manualMultiplierOverride != null) {
    return match.manualMultiplierOverride;
  }

  if (isUsableConfig(config)) {
    return multiplierFromConfig(match, config);
  }

  const derby = isClassicPairByName(match);

  switch (match.competition) {
    case Competition.PremierLeague:
      return derby ? 2 : 1;
    case Competition.FACup:
      if (match.phase === MatchPhase.FACupFinal) return 3;
      if (match.phase === MatchPhase.FACupSemiFinal) return 2;
      return derby ? 2 : 1;
    case Competition.Championship:
      if (match.phase === MatchPhase.PlayoffSemiFinal || match.phase === MatchPhase.PlayoffFinal)
        return 2;
      return derby ? 2 : 1;
    case Competition.LeagueOne:
      return 2;
    case Competition.FifaWorldCup: {
      // Phase multiplier, doubled for knockout classics (both world champions).
      const base = worldCupPhaseMultiplier(match.phase);
      return isClassic(match) ? base * 2 : base;
    }
    default:
      return 1;
  }
}

/** A config is usable only when it actually carries a multiplier table (guards empty/partial payloads). */
function isUsableConfig(config?: ScoringConfig | null): config is ScoringConfig {
  return !!config && Array.isArray(config.multiplierRules) && config.multiplierRules.length > 0;
}

/** Multiplier from a per-season config: (competition, phase) row, falling back to Regular. */
function multiplierFromConfig(match: RoundMatch, config: ScoringConfig): number {
  const classic = isClassicFromConfig(match, config);
  const rules = config.multiplierRules ?? [];
  const rule =
    rules.find((r) => r.competition === match.competition && r.phase === match.phase) ??
    rules.find((r) => r.competition === match.competition && r.phase === MatchPhase.Regular);
  if (!rule) return 1;
  return classic ? rule.classicMultiplier : rule.multiplier;
}

/**
 * Both teams belong to the same classic group of the season config (matches the backend by
 * team id). A group-less classic — an older payload — pairs with any other group-less one,
 * which is how the flat list used to behave.
 */
function isClassicFromConfig(match: RoundMatch, config: ScoringConfig): boolean {
  const groups = new Map(
    (config.teams ?? [])
      .filter((t) => t.isClassic)
      .map((t) => [t.teamId, t.classicCompetition ?? null] as const),
  );
  if (!groups.has(match.homeTeamId) || !groups.has(match.awayTeamId)) return false;
  return groups.get(match.homeTeamId) === groups.get(match.awayTeamId);
}

export function isClassic(match: RoundMatch, config?: ScoringConfig | null): boolean {
  if (isUsableConfig(config)) {
    return isClassicFromConfig(match, config);
  }
  if (
    match.competition === Competition.PremierLeague ||
    match.competition === Competition.Championship
  ) {
    return isClassicPairByName(match);
  }
  if (match.competition === Competition.FifaWorldCup) {
    return (
      isWorldCupKnockout(match.phase) &&
      isWorldChampion(match.homeTeamName) &&
      isWorldChampion(match.awayTeamName)
    );
  }
  return false;
}

export function isLeagueOne(match: RoundMatch): boolean {
  return match.competition === Competition.LeagueOne;
}

export function phaseLabel(phase: MatchPhase): string {
  switch (phase) {
    case MatchPhase.PlayoffSemiFinal:
      return 'Semifinal (Playoff)';
    case MatchPhase.PlayoffFinal:
      return 'Final (Playoff)';
    case MatchPhase.FACupSemiFinal:
      return 'Semifinal';
    case MatchPhase.FACupFinal:
      return 'Final';
    case MatchPhase.Other:
      return 'Outra';
    case MatchPhase.WorldCupGroupStage:
      return 'Fase de grupos';
    case MatchPhase.WorldCupRoundOf32:
      return '16-avos de final';
    case MatchPhase.WorldCupRoundOf16:
      return 'Oitavas de final';
    case MatchPhase.WorldCupQuarterFinal:
      return 'Quartas de final';
    case MatchPhase.WorldCupSemiFinal:
      return 'Semifinal';
    case MatchPhase.WorldCupThirdPlace:
      return 'Decisão de 3º lugar';
    case MatchPhase.WorldCupFinal:
      return 'Final';
    default:
      return '';
  }
}

/**
 * The i18n key that names a match's round of its own competition — not the pool's round. A
 * cup counts rounds ("3ª fase"), a league matchdays ("Rodada 15"). Read with `{ n }`:
 * `{{ matchdayKey(m.competition) | translate: { n: m.competitionMatchday } }}`.
 */
export function matchdayKey(competition: Competition): string {
  return competition === Competition.FACup ? 'matchday.cup' : 'matchday.league';
}

/** Anything that carries a competition and, maybe, the round of it. */
export interface MatchdayCarrier {
  competition: Competition;
  competitionMatchday?: number | null;
}

/** One competition and the distinct rounds of it a set of matches belongs to, ascending. */
export interface CompetitionMatchdays {
  competition: Competition;
  matchdays: number[];
}

/** The order competitions are listed in wherever the app groups matches by competition. */
export const COMPETITION_ORDER: readonly Competition[] = [
  Competition.PremierLeague,
  Competition.Championship,
  Competition.FACup,
  Competition.LeagueOne,
  Competition.FifaWorldCup,
];

/**
 * Which rounds of which competitions a set of matches comes from — "Premier League 15,
 * Championship 21" — in {@link COMPETITION_ORDER}. Matches without a known round are left
 * out, and so is a competition none of whose matches has one.
 */
export function competitionMatchdays(matches: readonly MatchdayCarrier[]): CompetitionMatchdays[] {
  const byCompetition = new Map<Competition, Set<number>>();
  for (const m of matches) {
    if (m.competitionMatchday == null) continue;
    const set = byCompetition.get(m.competition) ?? new Set<number>();
    set.add(m.competitionMatchday);
    byCompetition.set(m.competition, set);
  }
  return COMPETITION_ORDER.filter((c) => byCompetition.has(c)).map((competition) => ({
    competition,
    matchdays: [...byCompetition.get(competition)!].sort((a, b) => a - b),
  }));
}

/**
 * The competitions a set of matches takes from more than one round — Premier League 16 and 17
 * picked together. Rounds the source did not name are left out, as in {@link competitionMatchdays}.
 */
export function mixedMatchdays(matches: readonly MatchdayCarrier[]): CompetitionMatchdays[] {
  return competitionMatchdays(matches).filter((g) => g.matchdays.length > 1);
}

/** How {@link formatCompetitionMatchdays} words its parts. */
export interface MatchdayWording {
  /** A cup round on its own: 3 → "3ª fase". */
  cupRound: (n: number) => string;
  /** Several items as one phrase: ["15", "16"] → "15 e 16". */
  list: (items: string[]) => string;
  /** A competition's name; defaults to {@link competitionLabel}. */
  label?: (competition: Competition) => string;
}

/**
 * "Premier League 15 · Championship 21 e 22 · FA Cup 3ª fase": a league reads as its bare
 * matchday numbers (the name already says it is a league), a cup as its worded rounds.
 * Empty when no match has a known round.
 */
export function formatCompetitionMatchdays(
  matches: readonly MatchdayCarrier[],
  wording: MatchdayWording,
): string {
  const label = wording.label ?? competitionLabel;
  return competitionMatchdays(matches)
    .map(({ competition, matchdays }) => {
      const items =
        competition === Competition.FACup
          ? matchdays.map(wording.cupRound)
          : matchdays.map((n) => `${n}`);
      return `${label(competition)} ${wording.list(items)}`;
    })
    .join(' · ');
}

/** A conjunction list in a locale: ["15", "16", "17"] → "15, 16 e 17" in pt-BR. */
export function listInLocale(items: string[], locale: string): string {
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items);
}

/** Display name of a competition (proper nouns: the same in every language). */
export function competitionLabel(competition: Competition): string {
  switch (competition) {
    case Competition.PremierLeague:
      return 'Premier League';
    case Competition.FACup:
      return 'FA Cup';
    case Competition.Championship:
      return 'Championship';
    case Competition.LeagueOne:
      return 'League One';
    case Competition.FifaWorldCup:
      return 'FIFA World Cup';
    default:
      return competition;
  }
}
