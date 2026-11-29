import { expect, test } from '@playwright/test';
import { ApiHandler, installApi, path, seedAuth } from './support';

const roundWithMatches = {
  id: 'r7',
  seasonId: 's1',
  number: 41,
  title: null,
  startDate: '2026-05-20T00:00:00Z',
  endDate: '2026-05-24T23:59:59Z',
  status: 'Published',
  firstMatchStartsAt: '2026-05-23T13:30:00Z',
  publishedAt: '2026-05-20T10:00:00Z',
  lockedAt: null,
  mirrorPublishedAt: null,
  flavio: {
    applies: true,
    leaderNames: ['Murilo Nery'],
    deadlineUtc: '2026-05-22T23:59:00Z',
    windowHours: 24,
    deadlineCappedByLock: false,
  },
  createdAt: '2026-01-01T00:00:00Z',
  matches: [
    {
      id: 'm1',
      roundId: 'r7',
      competition: 'PremierLeague',
      phase: 'Regular',
      homeTeamId: 't1',
      homeTeamName: 'Arsenal',
      awayTeamId: 't2',
      awayTeamName: 'Chelsea',
      startsAt: '2026-05-23T13:30:00Z',
      order: 0,
      isFinished: false,
    },
    {
      id: 'm4',
      roundId: 'r7',
      competition: 'PremierLeague',
      phase: 'Regular',
      homeTeamId: 't7',
      homeTeamName: 'Wolverhampton Wanderers',
      awayTeamId: 't8',
      awayTeamName: 'Leeds United',
      startsAt: '2026-05-23T16:00:00Z',
      order: 3,
      isFinished: false,
    },
    {
      id: 'm5',
      roundId: 'r7',
      competition: 'PremierLeague',
      phase: 'Regular',
      homeTeamId: 't9',
      // The spelling the fixture feed uses, alongside a club the group asked to shorten.
      homeTeamName: 'Liverpool FC',
      awayTeamId: 't10',
      awayTeamName: 'Nottingham Forest',
      startsAt: '2026-05-23T18:00:00Z',
      order: 4,
      isFinished: false,
    },
    {
      id: 'm2',
      roundId: 'r7',
      competition: 'Championship',
      phase: 'Regular',
      homeTeamId: 't5',
      homeTeamName: 'Millwall',
      awayTeamId: 't6',
      awayTeamName: 'West Ham United',
      startsAt: '2026-05-23T16:00:00Z',
      order: 1,
      isFinished: false,
    },
    {
      id: 'm3',
      roundId: 'r7',
      competition: 'LeagueOne',
      phase: 'Regular',
      homeTeamId: 't3',
      homeTeamName: 'Bolton',
      awayTeamId: 't4',
      awayTeamName: 'Stockport',
      startsAt: '2026-05-24T12:00:00Z',
      order: 2,
      isFinished: false,
    },
  ],
};

/**
 * The round page also loads its coverage and Flávio panels. Left unmocked they get `{}`,
 * their templates throw on a missing list, and the broken change-detection pass can
 * swallow the toast this spec waits for.
 */
const panelMocks: ApiHandler[] = [
  {
    method: 'GET',
    match: path('/admin/rounds/r7/predictions/coverage'),
    respond: () => ({
      json: {
        roundId: 'r7',
        matchCount: 6,
        totalParticipants: 0,
        completeParticipants: 0,
        missing: [],
      },
    }),
  },
  {
    method: 'GET',
    match: path('/admin/rounds/r7/flavio-overrides'),
    respond: () => ({ json: { roundId: 'r7', applies: false, participants: [] } }),
  },
];

test.describe('Round group message', () => {
  test('shows the copy-ready message and copies it', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await seedAuth(page, 'pt-BR');
    await installApi(page, [
      { method: 'GET', match: path('/rounds/r7'), respond: () => ({ json: roundWithMatches }) },
      ...panelMocks,
    ]);

    await page.goto('/admin/rounds/r7?tab=messages');

    await expect(page.getByText('Mensagem para o grupo')).toBeVisible();
    const pre = page.locator('pre');
    await expect(pre).toContainText('*Palpitão England 2025/2026*');
    await expect(pre).toContainText('______, Rodada 41');
    await expect(pre).toContainText('*Premier League*');
    await expect(pre).toContainText('Arsenal x Chelsea (×2)');
    // The full names come from the API; the message prints them short.
    await expect(pre).toContainText('Wolves x Leeds');
    await expect(pre).toContainText('Liverpool x Nottingham');
    await expect(pre).not.toContainText('Liverpool FC');
    await expect(pre).not.toContainText('Nottingham Forest');
    await expect(pre).toContainText('*Championship*');
    await expect(pre).toContainText('Millwall x West Ham (×2)');
    await expect(pre).toContainText('Bolton x Stockport (×2)');
    await expect(pre).toContainText('Palpites até');
    await expect(pre).toContainText('*REGRA FLÁVIO:* @Murilo Nery tem até 24 horas para palpitar');

    await page.getByRole('button', { name: 'Copiar', exact: true }).click();
    await expect(page.locator('.toast-body')).toHaveText('Mensagem copiada!');

    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('______, Rodada 41');
    expect(clip).toContain('Arsenal x Chelsea (×2)');
    expect(clip).toContain('Palpites até');
  });

  test('copies the reply template alone, without the notice', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await seedAuth(page, 'pt-BR');
    await installApi(page, [
      { method: 'GET', match: path('/rounds/r7'), respond: () => ({ json: roundWithMatches }) },
      ...panelMocks,
    ]);

    await page.goto('/admin/rounds/r7?tab=messages');

    await page.getByRole('button', { name: 'Copiar só o modelo' }).click();
    await expect(page.locator('.toast-body')).toHaveText('Mensagem copiada!');

    const clip = await page.evaluate(() => navigator.clipboard.readText());
    // The template opens on the title; the Windows clipboard hands lines back as \r\n.
    expect(clip).toMatch(/^\*Palpitão England 2025\/2026\*\r?\n______, Rodada 41/);
    expect(clip).toContain('Bolton x Stockport (×2)');
    expect(clip).not.toContain('Palpites até');
    expect(clip).not.toContain('REGRA FLÁVIO');
  });
});
