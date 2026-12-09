import { describe, expect, it } from 'vitest';
import { Competition, MatchPhase, RoundStatus } from '@core/models/enums';
import { Round, RoundMatch } from '@core/models';
import { buildRoundMessage, buildRoundMessageParts } from './round-message.util';

function match(partial: Partial<RoundMatch>): RoundMatch {
  return {
    id: partial.id ?? 'm',
    roundId: 'r1',
    competition: partial.competition ?? Competition.PremierLeague,
    phase: partial.phase ?? MatchPhase.Regular,
    homeTeamId: 'h',
    homeTeamName: partial.homeTeamName ?? 'Home',
    awayTeamId: 'a',
    awayTeamName: partial.awayTeamName ?? 'Away',
    startsAt: partial.startsAt ?? '2026-05-23T13:30:00Z',
    order: partial.order ?? 0,
    isFinished: false,
    manualMultiplierOverride: partial.manualMultiplierOverride ?? null,
    competitionMatchday: partial.competitionMatchday ?? null,
  };
}

function round(matches: RoundMatch[], extra: Partial<Round> = {}): Round {
  return {
    id: 'r1',
    seasonId: 's1',
    number: 41,
    title: null,
    status: RoundStatus.Draft,
    createdAt: '2026-01-01T00:00:00Z',
    matches,
    ...extra,
  };
}

describe('buildRoundMessage', () => {
  it('announces the deadline one minute before the first kickoff', () => {
    // Draft round: no firstMatchStartsAt yet, so it falls back to the earliest match.
    const msg = buildRoundMessage(round([match({ startsAt: '2026-05-23T13:30:00Z' })]));

    const deadline = new Date('2026-05-23T13:29:00Z');
    const expected = `${deadline.getHours()}h${`${deadline.getMinutes()}`.padStart(2, '0')}`;
    expect(msg).toContain(`Palpites até ${expected}`);
  });

  it('prefers the deadline the API computed', () => {
    const msg = buildRoundMessage(
      round([match({ startsAt: '2026-05-23T13:30:00Z' })], {
        firstMatchStartsAt: '2026-05-23T13:30:00Z',
        predictionDeadlineUtc: '2026-05-23T10:00:00Z',
      }),
    );

    const deadline = new Date('2026-05-23T10:00:00Z');
    const expected = `${deadline.getHours()}h${`${deadline.getMinutes()}`.padStart(2, '0')}`;
    expect(msg).toContain(`Palpites até ${expected}`);
  });

  it('renders the name placeholder, round number, deadline and grouped matches with multipliers', () => {
    const msg = buildRoundMessage(
      round([
        match({
          id: '1',
          competition: Competition.PremierLeague,
          homeTeamName: 'Arsenal',
          awayTeamName: 'Chelsea',
          startsAt: '2026-05-23T13:30:00Z',
        }),
        match({
          id: '2',
          competition: Competition.Championship,
          phase: MatchPhase.PlayoffFinal,
          homeTeamName: 'Hull',
          awayTeamName: 'Middlesbrough',
          startsAt: '2026-05-24T15:00:00Z',
        }),
        match({
          id: '4',
          competition: Competition.Championship,
          homeTeamName: 'Millwall',
          awayTeamName: 'West Ham United',
          startsAt: '2026-05-24T17:00:00Z',
        }),
        match({
          id: '3',
          competition: Competition.LeagueOne,
          homeTeamName: 'Bolton',
          awayTeamName: 'Stockport',
          startsAt: '2026-05-24T12:00:00Z',
        }),
      ]),
      'Palpitão England 2025/2026',
    );

    // The header is the group/season name passed in (an example group, not the product),
    // in WhatsApp bold like every heading of the message.
    expect(msg).toContain('*Palpitão England 2025/2026*');
    expect(msg).toContain('______, Rodada 41');
    expect(msg).toMatch(/Palpites até \d{1,2}h\d{2} de \p{L}+ \(\d{2}\/\d{2}\/\d{4}\):/u);

    expect(msg).toContain('*Premier League*');
    expect(msg).toContain('Arsenal x Chelsea (×2)'); // Big Seven derby
    expect(msg).toContain('*Championship*');
    expect(msg).toContain('Hull x Middlesbrough (Final (Playoff) ×2)');
    // Championship derby, printed short — the ×2 proves the classic rule still reads
    // the full "West Ham United" the API sent.
    expect(msg).toContain('Millwall x West Ham (×2)');
    expect(msg).toContain('*League One*');
    expect(msg).toContain('Bolton x Stockport (×2)');
    expect(msg).toContain('Regras:');
  });

  it('honours a manual multiplier override', () => {
    const msg = buildRoundMessage(
      round([
        match({
          competition: Competition.FACup,
          phase: MatchPhase.FACupFinal,
          homeTeamName: 'Chelsea',
          awayTeamName: 'Manchester City',
          manualMultiplierOverride: 3,
        }),
      ]),
    );
    expect(msg).toContain('Chelsea x Man City (Final ×3)');
  });

  it('prints the short team names', () => {
    const msg = buildRoundMessage(
      round([
        match({
          id: '1',
          competition: Competition.PremierLeague,
          homeTeamName: 'Manchester City',
          awayTeamName: 'Manchester United',
          startsAt: '2026-05-23T13:30:00Z',
        }),
        match({
          id: '2',
          competition: Competition.Championship,
          homeTeamName: 'Wolverhampton Wanderers',
          awayTeamName: 'Queens Park Rangers',
          startsAt: '2026-05-24T15:00:00Z',
        }),
      ]),
    );

    // The (×2) is the point of this case: the classic multiplier is computed from the
    // full name, so it only survives if the shortening stays in the formatting.
    expect(msg).toContain('Man City x Man Utd (×2)');
    expect(msg).toContain('Wolves x QPR');
  });

  it('leaves teams outside the table untouched', () => {
    // National teams arrive from the fixture import in Portuguese and are not in the
    // abbreviation table — shortening them would break the OCR round trip.
    const msg = buildRoundMessage(
      round([
        match({
          competition: Competition.FifaWorldCup,
          phase: MatchPhase.WorldCupGroupStage,
          homeTeamName: 'Nova Zelândia',
          awayTeamName: 'Arábia Saudita',
        }),
      ]),
    );
    expect(msg).toContain('Nova Zelândia x Arábia Saudita');
  });

  it('announces the rule window on the Flávio line', () => {
    const msg = buildRoundMessage(
      round([match({ homeTeamName: 'Arsenal', awayTeamName: 'Chelsea' })], {
        flavio: {
          applies: true,
          leaderNames: ['Murilo Nery'],
          deadlineUtc: '2026-05-22T23:59:00Z',
          windowHours: 24,
        },
      }),
    );
    expect(msg).toContain('*REGRA FLÁVIO:* @Murilo Nery tem até 24 horas para palpitar');
  });

  it('prefers the exact deadline when the general lock cut the window short', () => {
    const msg = buildRoundMessage(
      round([match({})], {
        flavio: {
          applies: true,
          leaderNames: ['Murilo Nery'],
          deadlineUtc: '2026-05-22T23:59:00Z',
          windowHours: 12,
          deadlineCappedByLock: true,
        },
      }),
    );
    // Announcing "12 horas" would promise time the leader does not have.
    expect(msg).not.toContain('12 horas');
    expect(msg).toMatch(/\*REGRA FLÁVIO:\* @Murilo Nery tem até \d{1,2}h\d{2} de .+ para palpitar/);
  });

  it('agrees the verb with tied leaders', () => {
    const msg = buildRoundMessage(
      round([match({})], {
        flavio: {
          applies: true,
          leaderNames: ['Murilo Nery', 'Vitor'],
          deadlineUtc: '2026-05-22T23:59:00Z',
          windowHours: 24,
        },
      }),
    );
    expect(msg).toContain('*REGRA FLÁVIO:* @Murilo Nery, @Vitor têm até 24 horas para palpitar');
  });

  it('omits the Flávio line when there is no leader or no deadline', () => {
    const noLeader = buildRoundMessage(
      round([match({})], { flavio: { applies: true, leaderNames: [], deadlineUtc: null } }),
    );
    expect(noLeader).not.toContain('para palpitar');

    const noFlavio = buildRoundMessage(round([match({})]));
    expect(noFlavio).not.toContain('para palpitar');
  });

  it('keeps the name blank instead of the round title', () => {
    // The second line is where the participant writes their own name, so the round's
    // title must not take it over — it still shows in the rounds list and dashboard.
    const msg = buildRoundMessage(round([match({})], { title: 'Primeira Rodada' }));

    expect(msg).toContain('______, Rodada 41');
    expect(msg).not.toContain('Primeira Rodada');
  });

  it('shows a placeholder when the round has no matches', () => {
    const msg = buildRoundMessage(round([]));
    expect(msg).toContain('______, Rodada 41');
    expect(msg).toContain('Sem jogos cadastrados ainda.');
    expect(msg).not.toContain('Palpites até');
  });

  it('prints a part of a round played in parts with a dot, which OCR never reads as a score', () => {
    const msg = buildRoundMessage(round([match({})], { number: 10, part: 2 }));
    expect(msg).toContain('______, Rodada 10.2');
  });

  const flavio24 = {
    applies: true,
    leaderNames: ['Ezau'],
    deadlineUtc: '2026-05-22T23:59:00Z',
    windowHours: 24,
  };

  const mixed = () =>
    round(
      [
        match({ id: '1', homeTeamName: 'Arsenal', awayTeamName: 'Manchester City' }),
        match({
          id: '2',
          competition: Competition.Championship,
          homeTeamName: 'Derby',
          awayTeamName: 'Watford',
        }),
        match({
          id: '3',
          competition: Competition.LeagueOne,
          homeTeamName: 'Stevenage',
          awayTeamName: 'Blackpool',
        }),
      ],
      { number: 16, flavio: flavio24 },
    );

  it('puts the notice on top and the reply template below it', () => {
    const msg = buildRoundMessage(mixed(), 'Palpitão England 2026/2027');

    // Everything the group only reads comes first, so the reply is one block from the title down.
    const order = [
      'Palpites até',
      '*REGRA FLÁVIO:*',
      'Regras:',
      '*Palpitão England 2026/2027*',
      '______, Rodada 16',
      '*Premier League*',
    ].map((s) => msg.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The template ends with the last match: nothing trails it into the screenshot.
    expect(msg.endsWith('Stevenage x Blackpool (×2)')).toBe(true);
  });

  it('prints the competitions back to back, with no blank line between them', () => {
    const msg = buildRoundMessage(mixed());
    expect(msg).toContain('Arsenal x Man City (×2)\n*Championship*\nDerby x Watford\n*League One*');
    // Only the one after the name line separates the header from the fixtures.
    expect(msg).toContain('______, Rodada 16\n\n*Premier League*');
  });

  it('splits off the reply template, which carries none of the notice', () => {
    const { notice, template } = buildRoundMessageParts(mixed(), 'Palpitão England 2026/2027');

    expect(template.startsWith('*Palpitão England 2026/2027*\n______, Rodada 16\n')).toBe(true);
    expect(template).not.toContain('Palpites até');
    expect(template).not.toContain('REGRA FLÁVIO');
    expect(template).not.toContain('Regras:');
    expect(notice).toContain('Palpites até');
    expect(notice).toContain('*REGRA FLÁVIO:* @Ezau tem até 24 horas para palpitar');
    expect(notice).toContain('Regras:');
    expect(buildRoundMessage(mixed(), 'Palpitão England 2026/2027')).toBe(
      `${notice}\n\n${template}`,
    );
  });

  it('names the competitions’ own rounds in the notice and leaves the OCR template alone', () => {
    const matches = [
      match({ id: '1', competition: Competition.PremierLeague, competitionMatchday: 15 }),
      match({ id: '2', competition: Competition.PremierLeague, competitionMatchday: 16 }),
      match({ id: '3', competition: Competition.Championship, competitionMatchday: 21 }),
      match({ id: '4', competition: Competition.FACup, competitionMatchday: 3 }),
      match({ id: '5', competition: Competition.LeagueOne }),
    ];
    const withRounds = buildRoundMessageParts(round(matches), 'Palpitão');
    const without = buildRoundMessageParts(
      round(matches.map((m) => ({ ...m, competitionMatchday: null }))),
      'Palpitão',
    );

    expect(withRounds.notice).toContain(
      'Rodadas: Premier League 15 e 16 · Championship 21 · FA Cup 3ª fase',
    );
    expect(withRounds.template).toBe(without.template);
    expect(without.notice).not.toContain('Rodadas:');
  });

  it('has no notice when the round has no matches', () => {
    const { notice, template } = buildRoundMessageParts(round([]), 'Palpitão');
    expect(notice).toBe('');
    expect(template).toBe('*Palpitão*\n______, Rodada 41\n\nSem jogos cadastrados ainda.');
  });
});
