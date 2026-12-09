import { expect, test } from '@playwright/test';
import { installApi, path, seedAuth } from './support';

const seasons = [
  {
    id: 's1',
    name: 'England 2025/2026',
    startDate: '2025-08-01',
    endDate: '2026-05-31',
    isActive: true,
  },
];

function candidate(
  externalId: string,
  home: string,
  away: string,
  startsAt: string,
  competition = 'PremierLeague',
  extra: Partial<Record<string, unknown>> = {},
) {
  return {
    externalId,
    competition,
    phase: 'Regular',
    homeTeamName: home,
    awayTeamName: away,
    startsAt,
    source: 'OneFootball',
    isClassicMatch: false,
    suggestedMultiplier: 1,
    isAlreadyAddedToRound: false,
    ...extra,
  };
}

/** "Today" for the calendar: a Wednesday before the matchdays the mocks return. */
const TODAY = new Date('2026-08-12T10:00:00');

test.describe('Round-by-period fixture import', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(TODAY);
  });

  test('pre-selects the next window of matchdays and saves the round', async ({ page }) => {
    await seedAuth(page, 'pt-BR');

    const searched: Array<Record<string, unknown>> = [];
    const created: Array<Record<string, unknown>> = [];
    const imported: Array<Record<string, unknown>> = [];

    await installApi(page, [
      { method: 'GET', match: path('/seasons'), respond: () => ({ json: seasons }) },
      {
        method: 'GET',
        match: path('/rounds'),
        respond: () => ({
          json: [
            { id: 'a', seasonId: 's1', number: 6, status: 'Scored' },
            {
              id: 'b',
              seasonId: 's1',
              number: 7,
              status: 'Scored',
              startDate: '2026-08-08T00:00:00Z',
              endDate: '2026-08-10T23:59:59Z',
            },
          ],
        }),
      },
      {
        method: 'POST',
        match: path('/admin/fixtures/search'),
        respond: (req) => {
          searched.push(req.postDataJSON());
          return {
            json: {
              source: 'OneFootball',
              fixtures: [
                candidate('of-1', 'Arsenal', 'Chelsea', '2026-08-15T13:30:00Z', 'PremierLeague', {
                  competitionMatchday: 1,
                  isClassicMatch: true,
                  suggestedMultiplier: 2,
                }),
                candidate('of-2', 'Luton', 'Reading', '2026-08-16T15:00:00Z', 'LeagueOne', {
                  competitionMatchday: 2,
                  suggestedMultiplier: 2,
                }),
                candidate('of-3', 'Everton', 'Fulham', '2026-08-17T19:00:00Z', 'PremierLeague', {
                  competitionMatchday: 1,
                }),
                // Already in round 7 of the season: shown, but locked.
                candidate('of-4', 'Brighton', 'Wolves', '2026-08-16T13:00:00Z', 'PremierLeague', {
                  competitionMatchday: 1,
                  existingRoundNumber: 7,
                  existingRoundPart: 0,
                }),
                candidate('of-5', 'Leeds', 'Burnley', '2026-08-22T14:00:00Z', 'PremierLeague', {
                  competitionMatchday: 2,
                }),
              ],
            },
          };
        },
      },
      {
        method: 'POST',
        match: path('/rounds'),
        respond: (req) => {
          created.push(req.postDataJSON());
          return { status: 201, json: { id: 'r1', number: 8, matches: [] } };
        },
      },
      {
        method: 'POST',
        match: (p) => /\/admin\/rounds\/.+\/matches\/import$/.test(p),
        respond: (req) => {
          imported.push(req.postDataJSON());
          return {
            json: {
              importedCount: 3,
              skippedDuplicateCount: 0,
              createdTeamCount: 1,
              skippedDuplicates: [],
            },
          };
        },
      },
    ]);

    await page.goto('/admin/rounds/new');

    // Number and name are pre-filled sequentially (existing max is 7 → next 8).
    await expect(page.locator('input[formControlName="number"]')).toHaveValue('8');
    await expect(page.locator('input[formControlName="title"]')).toHaveValue('Oitava Rodada');

    // The calendar draws the competition rounds and marks round 7 on its days.
    await expect(page.locator('.pc__bar-label', { hasText: 'PL 1' }).first()).toBeVisible();
    await expect(page.locator('[data-day="2026-08-08"] .pc__mark')).toHaveText('R7');

    // With no interaction the period is the first window after round 7: PL 1 + L1 2, 15–17.
    await expect(page.locator('#rf-startDate')).toHaveValue('2026-08-15');
    await expect(page.locator('#rf-endDate')).toHaveValue('2026-08-17');
    await expect(page.getByText('Arsenal')).toBeVisible();
    await expect(page.getByText('Fulham')).toBeVisible();
    await expect(page.getByText('Leeds')).toHaveCount(0);
    await expect(page.getByText('Já está na rodada 7')).toBeVisible();
    // One fetch for the visible weeks, scoped to the season being created for.
    expect(searched).toHaveLength(1);
    expect(searched[0]).toMatchObject({ seasonId: 's1' });

    // A tap starts a period snapped to that day's rounds and suggests its end; a second tap
    // (Saturday 22) moves the end to the last match of PL 2. No new request either way.
    await page.locator('[data-day="2026-08-16"]').click();
    await expect(page.locator('#rf-startDate')).toHaveValue('2026-08-15');
    await expect(page.getByText('Fim sugerido')).toBeVisible();
    await page.locator('[data-day="2026-08-22"]').click();
    await expect(page.locator('#rf-endDate')).toHaveValue('2026-08-22');
    await expect(page.getByText('Leeds')).toBeVisible();
    expect(searched).toHaveLength(1);

    // Select all: the locked match stays out, and PL 1 + PL 2 together raise the warning.
    await page.getByRole('button', { name: 'Selecionar todos' }).click();
    await expect(
      page.locator('span.fw-semibold', { hasText: '4 jogo(s) selecionado(s)' }),
    ).toBeVisible();
    await expect(page.getByText('Premier League 1 e 2', { exact: false })).toBeVisible();

    // Saving asks first; going back changes nothing.
    await page.getByRole('button', { name: /Salvar rodada/ }).click();
    await expect(page.getByText('Rodadas misturadas')).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    expect(created).toHaveLength(0);

    // Back to PL 1 only (unticking Leeds), then save without a question.
    await page.getByRole('checkbox', { name: 'Leeds x Burnley' }).uncheck();
    await page.getByRole('button', { name: /Salvar rodada/ }).click();

    await expect(page.locator('.toast-body')).toContainText('3 jogo(s) importado(s)');
    expect(created[0]).toMatchObject({
      startDate: '2026-08-15T00:00:00',
      endDate: '2026-08-22T23:59:59',
    });
    expect(imported).toHaveLength(1);
    expect((imported[0].fixtures as unknown[]).length).toBe(3);
  });

  test('typed dates still work, and a backwards range is flagged', async ({ page }) => {
    await seedAuth(page, 'pt-BR');
    await installApi(page, [
      { method: 'GET', match: path('/seasons'), respond: () => ({ json: seasons }) },
      {
        method: 'POST',
        match: path('/admin/fixtures/search'),
        respond: () => ({ json: { source: 'OneFootball', fixtures: [] } }),
      },
    ]);

    await page.goto('/admin/rounds/new');
    await page.getByText('Digitar as datas').click();
    await page.fill('#rf-startDate', '2026-08-17');
    await page.fill('#rf-endDate', '2026-08-15');

    await expect(
      page.getByText('A data final deve ser maior ou igual à data inicial.'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Criar rodada/ })).toBeDisabled();
  });

  test('imports fixtures into an existing round, confirming a mix of rounds', async ({ page }) => {
    await seedAuth(page, 'pt-BR');

    const existingRound = {
      id: 'r1',
      seasonId: 's1',
      number: 5,
      title: null,
      startDate: '2026-08-15T00:00:00Z',
      endDate: '2026-08-17T23:59:59Z',
      status: 'Draft',
      firstMatchStartsAt: null,
      publishedAt: null,
      lockedAt: null,
      mirrorPublishedAt: null,
      createdAt: '2026-01-01T00:00:00Z',
      matches: [],
    };
    const imported: Array<Record<string, unknown>> = [];

    await installApi(page, [
      { method: 'GET', match: path('/rounds/r1'), respond: () => ({ json: existingRound }) },
      { method: 'GET', match: path('/teams'), respond: () => ({ json: [] }) },
      {
        method: 'POST',
        match: path('/admin/fixtures/search'),
        respond: () => ({
          json: {
            source: 'OneFootball',
            fixtures: [
              candidate('of-9', 'Arsenal', 'Chelsea', '2026-08-15T13:30:00Z', 'PremierLeague', {
                competitionMatchday: 1,
                isClassicMatch: true,
                suggestedMultiplier: 2,
              }),
              candidate('of-10', 'Leeds', 'Burnley', '2026-08-16T13:30:00Z', 'PremierLeague', {
                competitionMatchday: 2,
              }),
            ],
          },
        }),
      },
      {
        method: 'POST',
        match: (p) => /\/admin\/rounds\/r1\/matches\/import$/.test(p),
        respond: (req) => {
          imported.push(req.postDataJSON());
          return {
            json: {
              importedCount: 2,
              skippedDuplicateCount: 0,
              createdTeamCount: 0,
              skippedDuplicates: [],
            },
          };
        },
      },
    ]);

    await page.goto('/admin/rounds/r1/matches');
    await expect(page.getByText('Importar jogos por período')).toBeVisible();

    // The round's own period is selected and its fixtures listed, with no search button.
    await expect(page.getByText('Arsenal')).toBeVisible();
    await page.getByRole('button', { name: 'Selecionar todos' }).click();
    await page.getByRole('button', { name: /Adicionar jogos selecionados/ }).click();

    await expect(page.getByText('Rodadas misturadas')).toBeVisible();
    await page.getByRole('button', { name: 'Salvar mesmo assim' }).click();

    await expect(page.locator('.toast-body')).toContainText('2 jogo(s) importado(s)');
    expect(imported).toHaveLength(1);
    expect((imported[0].fixtures as unknown[]).length).toBe(2);
  });

  test('lists the next days of fixtures when the round has no period', async ({ page }) => {
    await seedAuth(page, 'pt-BR');

    const roundNoPeriod = {
      id: 'r2',
      seasonId: 's1',
      number: 6,
      title: null,
      startDate: null,
      endDate: null,
      status: 'Draft',
      firstMatchStartsAt: null,
      publishedAt: null,
      lockedAt: null,
      mirrorPublishedAt: null,
      createdAt: '2026-01-01T00:00:00Z',
      matches: [],
    };
    const searchCalls: Array<Record<string, unknown>> = [];

    await installApi(page, [
      { method: 'GET', match: path('/rounds/r2'), respond: () => ({ json: roundNoPeriod }) },
      { method: 'GET', match: path('/teams'), respond: () => ({ json: [] }) },
      {
        method: 'POST',
        match: path('/admin/fixtures/search'),
        respond: (req) => {
          searchCalls.push(req.postDataJSON());
          return {
            json: {
              source: 'TheSportsDB',
              fixtures: [
                candidate('of-auto', 'Arsenal', 'Chelsea', '2026-08-15T13:30:00Z', 'PremierLeague'),
              ],
            },
          };
        },
      },
    ]);

    await page.goto('/admin/rounds/r2/matches');

    await expect(page.getByText('Arsenal')).toBeVisible();
    await expect(
      page.locator('span.fw-semibold', { hasText: '0 jogo(s) selecionado(s)' }),
    ).toBeVisible();
    // The period's month and the calendar's weeks are one request, not two.
    expect(searchCalls).toHaveLength(1);
  });
});
