import { Competition } from '@core/models/enums';
import { Round, ScoringConfig } from '@core/models';
import { predictionDeadlineIso } from './deadline.util';
import {
  computeMultiplier,
  formatCompetitionMatchdays,
  listInLocale,
  phaseLabel,
} from './match.util';
import { roundLabel } from './round-name.util';
import { shortTeamName } from './team-name.util';

const COMP_LABEL: Record<Competition, string> = {
  [Competition.PremierLeague]: 'Premier League',
  [Competition.Championship]: 'Championship',
  [Competition.FACup]: 'FA Cup',
  [Competition.LeagueOne]: 'League One',
  [Competition.FifaWorldCup]: 'Copa do Mundo FIFA',
};

// Order the competitions appear in the group message.
const COMP_ORDER: Competition[] = [
  Competition.PremierLeague,
  Competition.Championship,
  Competition.FACup,
  Competition.LeagueOne,
  Competition.FifaWorldCup,
];

/**
 * Where the participant writes their name. A blank to fill in rather than a word to replace:
 * `_` is a WhatsApp emphasis marker the OCR already strips from a name, so a line sent back
 * unfilled names nobody, and one filled in beside the blank ("Ezau______") still reads "Ezau".
 */
const NAME_PLACEHOLDER = '______';

const RULES_LINE = 'Regras: ×2/×3 = multiplicador do jogo (clássicos, League One, mata-mata).';

/** The two halves of the group message. */
export interface RoundMessageParts {
  /** Deadline, Flávio rule and multiplier legend: read once, never sent back. Empty without matches. */
  notice: string;
  /** Title, name line and fixtures: what each participant fills in and returns in one screenshot. */
  template: string;
}

/**
 * Builds the WhatsApp-style group message for a round: the notice (deadline, the competitions'
 * own rounds, Flávio rule, multiplier legend) on top, then the template each participant sends
 * back — the group
 * title, a name blank with the round number and the matches grouped by competition with
 * their multipliers/phases annotated. Ready to copy — the `*…*` around the headings is
 * WhatsApp's bold syntax, rendered on paste.
 *
 * `config` is the season's scoring ruleset: with it the multipliers match a customised
 * season, without it they fall back to the historical defaults.
 */
export function buildRoundMessage(
  round: Round,
  groupTitle = '',
  config?: ScoringConfig | null,
): string {
  const { notice, template } = buildRoundMessageParts(round, groupTitle, config);
  return notice ? `${notice}\n\n${template}` : template;
}

/**
 * The group message split where the participant's reply starts. Everything the group only
 * needs to read sits above the template, so the reply is one contiguous, compact block — the
 * title down to the last match — that fits a single screenshot for the OCR import.
 */
export function buildRoundMessageParts(
  round: Round,
  groupTitle = '',
  config?: ScoringConfig | null,
): RoundMessageParts {
  const header: string[] = [];
  // Header is the current group/season name (not the product name).
  if (groupTitle.trim()) {
    header.push(`*${groupTitle.trim()}*`);
  }
  // The round's own title deliberately stays out — the line belongs to whoever is answering.
  // A part of a round played in parts prints as "10.2": the dot keeps the OCR from reading it
  // as a score.
  header.push(`${NAME_PLACEHOLDER}, Rodada ${roundLabel(round.number, round.part)}`);

  const matches = round.matches ?? [];
  if (matches.length === 0) {
    return { notice: '', template: [...header, '', 'Sem jogos cadastrados ainda.'].join('\n') };
  }

  // No blank line between competitions: the bold headings already separate the blocks, and
  // every line saved is room in the participant's screenshot.
  const fixtures: string[] = [];
  const multipliers = new Set<number>();
  for (const comp of COMP_ORDER) {
    const group = matches
      .filter((m) => m.competition === comp)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    if (group.length === 0) continue;

    fixtures.push(`*${COMP_LABEL[comp]}*`);
    for (const m of group) {
      const mult = computeMultiplier(m, config);
      multipliers.add(mult);
      const tags: string[] = [];
      const phase = phaseLabel(m.phase);
      if (phase) tags.push(phase);
      if (mult > 1) tags.push(`×${mult}`);
      const suffix = tags.length ? ` (${tags.join(' ')})` : '';
      // Short names are for display only — `computeMultiplier` above still sees the
      // full name, which is what `isBigSeven` matches on.
      fixtures.push(`${shortTeamName(m.homeTeamName)} x ${shortTeamName(m.awayTeamName)}${suffix}`);
    }
  }

  const notice: string[] = [];
  // The deadline is one minute before the first kickoff, not the kickoff itself.
  const deadline = predictionDeadlineIso(round);
  if (deadline) {
    notice.push(`Palpites até ${formatDeadline(deadline)}:`);
  }
  // Which rounds of the real competitions these are. Up here in the notice and never in the
  // template: the template comes back as a screenshot, and the OCR reads its competition
  // headings by their exact names and a "Rodada N" as the participant's name line.
  const matchdays = formatCompetitionMatchdays(matches, {
    cupRound: (n) => `${n}ª fase`,
    list: (items) => listInLocale(items, 'pt-BR'),
    label: (c) => COMP_LABEL[c],
  });
  if (matchdays) {
    notice.push(`Rodadas: ${matchdays}`);
  }
  const flavio = flavioLine(round);
  if (flavio) {
    notice.push(flavio);
  }
  if (multipliers.size > 1 || multipliers.has(2) || multipliers.has(3)) {
    notice.push(RULES_LINE);
  }

  return {
    notice: notice.join('\n\n'),
    template: [...header, '', ...fixtures].join('\n'),
  };
}

/** Flávio rule (round 16+): the leader has a special, earlier deadline. Null when it does not apply. */
function flavioLine(round: Round): string | null {
  const flavio = round.flavio;
  if (!flavio?.applies || flavio.leaderNames.length === 0 || !flavio.deadlineUtc) {
    return null;
  }

  const mentions = flavio.leaderNames.map((n) => `@${n}`).join(', ');
  const verb = flavio.leaderNames.length === 1 ? 'tem' : 'têm';
  // The group is told the rule's window ("24 horas"). When the general lock cuts that
  // window short the count would promise time the leader does not have, so the exact
  // instant takes over.
  const limit =
    flavio.windowHours && !flavio.deadlineCappedByLock
      ? `${flavio.windowHours} horas`
      : formatDeadline(flavio.deadlineUtc);
  return `*REGRA FLÁVIO:* ${mentions} ${verb} até ${limit} para palpitar`;
}

/** "11h29 de sábado (23/05/2026)" from an ISO timestamp, in local time. */
function formatDeadline(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => `${n}`.padStart(2, '0');
  const time = `${d.getHours()}h${pad(d.getMinutes())}`;
  const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' }).format(d);
  const date = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  return `${time} de ${weekday} (${date})`;
}
