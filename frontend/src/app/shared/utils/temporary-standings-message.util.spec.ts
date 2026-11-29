import { describe, expect, it } from 'vitest';
import { RoundStatus } from '@core/models/enums';
import { TemporaryStanding, TemporaryStandings } from '@core/models';
import { buildTemporaryStandingsMessage } from './temporary-standings-message.util';

function row(partial: Partial<TemporaryStanding>): TemporaryStanding {
  return {
    position: 1,
    userId: 'u1',
    name: 'João',
    roundTemporaryPoints: 0,
    currentOfficialTotalPoints: 0,
    projectedTotalPoints: 0,
    computedMatches: 17,
    remainingMatches: 6,
    willBeAbsent: false,
    ...partial,
  };
}

function standings(partial: Partial<TemporaryStandings> = {}): TemporaryStandings {
  return {
    roundId: 'r1',
    roundNumber: 12,
    isTemporary: true,
    roundStatus: RoundStatus.Published,
    lastUpdatedAt: '2026-08-22T14:50:00Z',
    computedMatches: 17,
    remainingMatches: 6,
    standings: [
      row({
        position: 1,
        userId: 'u1',
        name: 'Diego Cabaça',
        roundTemporaryPoints: 15,
        projectedTotalPoints: 476,
      }),
      row({
        position: 2,
        userId: 'u2',
        name: 'Vitor',
        roundTemporaryPoints: 11,
        projectedTotalPoints: 472,
      }),
      row({
        position: 3,
        userId: 'u3',
        name: 'Leonardo',
        roundTemporaryPoints: 11,
        projectedTotalPoints: 468,
      }),
    ],
    ...partial,
  };
}

describe('buildTemporaryStandingsMessage', () => {
  it('leads with the group name in bold and the round number', () => {
    const text = buildTemporaryStandingsMessage(standings(), 'Palpitão England');
    expect(text.startsWith('*Palpitão England*\nRodada 12 — parcial')).toBe(true);
  });

  it('omits the group line when there is no group title', () => {
    const text = buildTemporaryStandingsMessage(standings(), '   ');
    expect(text.startsWith('Rodada 12 — parcial')).toBe(true);
    expect(text).not.toContain('*');
  });

  it('labels a part of a round played in parts', () => {
    const text = buildTemporaryStandingsMessage(standings({ roundNumber: 10, roundPart: 2 }));
    expect(text.startsWith('Rodada 10.2 — parcial')).toBe(true);
  });

  it('falls back to a generic heading when the round number is missing', () => {
    // A backend that predates the roundNumber field.
    const text = buildTemporaryStandingsMessage(standings({ roundNumber: 0 }));
    expect(text).toContain('Parcial da rodada');
    expect(text).not.toContain('Rodada 0');
  });

  it('prints one line per participant with the round points and the projected total', () => {
    const text = buildTemporaryStandingsMessage(standings());
    expect(text).toContain('1. Diego Cabaça: +15 (476)');
    expect(text).toContain('2. Vitor: +11 (472)');
    expect(text).toContain('3. Leonardo: +11 (468)');
  });

  it('keeps the server order even when the round points disagree with it', () => {
    // The server ranks by projected season total, so a veteran on a big official total
    // leads someone who scored more this round. Re-sorting here would silently rewrite
    // the ranking the page shows.
    const text = buildTemporaryStandingsMessage(
      standings({
        standings: [
          row({
            position: 1,
            userId: 'u2',
            name: 'Veterano',
            roundTemporaryPoints: 4,
            projectedTotalPoints: 512,
          }),
          row({
            position: 2,
            userId: 'u1',
            name: 'Novato',
            roundTemporaryPoints: 15,
            projectedTotalPoints: 90,
          }),
        ],
      }),
    );
    expect(text).toMatch(/1\. Veterano: \+4 \(512\)[\s\S]*2\. Novato: \+15 \(90\)/);
  });

  it('shows how many places the round moves each participant', () => {
    // Edson was 5th: his +10 makes him the leader, and the old leader drops to 2nd.
    const text = buildTemporaryStandingsMessage(
      standings({
        standings: [
          row({
            position: 1,
            currentPosition: 5,
            userId: 'u5',
            name: 'Edson',
            roundTemporaryPoints: 10,
            projectedTotalPoints: 482,
          }),
          row({
            position: 2,
            currentPosition: 1,
            userId: 'u1',
            name: 'Vitor',
            roundTemporaryPoints: 3,
            projectedTotalPoints: 480,
          }),
          row({
            position: 3,
            currentPosition: 3,
            userId: 'u3',
            name: 'Leonardo',
            roundTemporaryPoints: 2,
            projectedTotalPoints: 470,
          }),
        ],
      }),
    );
    expect(text).toContain('1. Edson: +10 (482) ▲4\n');
    expect(text).toContain('2. Vitor: +3 (480) ▼1\n');
    // Holding the position adds nothing to the line.
    expect(text).toContain('3. Leonardo: +2 (470)\n');
  });

  it('puts the movement before the absence marker', () => {
    const text = buildTemporaryStandingsMessage(
      standings({
        standings: [
          row({ position: 1, currentPosition: 2, userId: 'u1', name: 'Diego' }),
          row({
            position: 2,
            currentPosition: 1,
            userId: 'u9',
            name: 'Caio Nunes',
            willBeAbsent: true,
          }),
        ],
      }),
    );
    expect(text).toContain('2. Caio Nunes: +0 (0) ▼1 — Ausente');
  });

  it('explains the parenthesised number and warns the standings are partial', () => {
    const text = buildTemporaryStandingsMessage(standings());
    expect(text).toContain('(x) = total projetado no geral');
    expect(text).toContain('⏱ Parcial — pode mudar até o fim da rodada.');
  });

  it('reports the match counts, in the plural', () => {
    const text = buildTemporaryStandingsMessage(standings());
    expect(text).toContain('17 jogos computados · 6 restantes');
  });

  it('reports the match counts in the singular when there is one of each', () => {
    const text = buildTemporaryStandingsMessage(
      standings({ computedMatches: 1, remainingMatches: 1 }),
    );
    expect(text).toContain('1 jogo computado · 1 restante');
  });

  it('appends the update time in the page format', () => {
    const iso = '2026-08-22T14:50:00Z';
    // Local time, like the DatePipe on the page — never hard-code the wall clock.
    const d = new Date(iso);
    const pad = (n: number) => `${n}`.padStart(2, '0');
    const expected = `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    expect(buildTemporaryStandingsMessage(standings({ lastUpdatedAt: iso }))).toContain(
      `atualizado ${expected}`,
    );
  });

  it('omits the update time when the round was never refreshed', () => {
    const text = buildTemporaryStandingsMessage(standings({ lastUpdatedAt: null }));
    expect(text).not.toContain('atualizado');
    expect(text).toContain('17 jogos computados · 6 restantes');
  });

  it('marks whoever is heading for an absence, leaving the other lines untouched', () => {
    const text = buildTemporaryStandingsMessage(
      standings({
        standings: [
          row({
            position: 1,
            userId: 'u1',
            name: 'Diego Cabaça',
            roundTemporaryPoints: 15,
            projectedTotalPoints: 476,
          }),
          row({ position: 2, userId: 'u9', name: 'Caio Nunes', willBeAbsent: true }),
        ],
      }),
    );

    expect(text).toContain('2. Caio Nunes: +0 (0) — Ausente');
    // The format the group already knows must not shift for everyone else.
    expect(text).toContain('1. Diego Cabaça: +15 (476)');
    expect(text).not.toContain('1. Diego Cabaça: +15 (476) —');
  });

  it('says so when there is nothing to rank yet', () => {
    const text = buildTemporaryStandingsMessage(standings({ standings: [] }), 'Palpitão England');
    expect(text).toContain('Ainda sem resultados para a parcial desta rodada.');
    expect(text).not.toContain('(x) =');
  });
});
