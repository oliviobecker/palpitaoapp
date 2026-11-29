import { expect, Page, test } from '@playwright/test';
import { ApiHandler, installApi, path, round, seedAuth } from './support';

/**
 * The admin round page is one route with four tabs picked by `?tab=`: Resumo (the bare URL),
 * Jogos, Palpites and Mensagens. Switching tabs only swaps the body — it never reloads the
 * round — and the open tab survives the actions that do reload it.
 */
const lockedRound = { ...round, status: 'Locked', lockedAt: '2026-01-02T00:00:00Z' };

const coverage: ApiHandler = {
  method: 'GET',
  match: path('/admin/rounds/r1/predictions/coverage'),
  respond: () => ({
    json: {
      roundId: 'r1',
      matchCount: 2,
      totalParticipants: 2,
      completeParticipants: 1,
      missing: [
        {
          userId: 'p2',
          name: 'Maria Souza',
          predictedCount: 0,
          willBeAbsent: true,
          hasOverride: false,
        },
      ],
    },
  }),
};

const flavio: ApiHandler = {
  method: 'GET',
  match: path('/admin/rounds/r1/flavio-overrides'),
  respond: () => ({ json: { roundId: 'r1', applies: false, participants: [] } }),
};

const tabLink = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Seções da rodada' }).getByRole('link', { name });

test.describe('Round detail tabs', () => {
  test('opens on Resumo and switches tabs without reloading the round', async ({ page }) => {
    await seedAuth(page, 'pt-BR');
    let roundLoads = 0;
    await installApi(page, [
      {
        method: 'GET',
        match: path('/rounds/r1'),
        respond: () => {
          roundLoads++;
          return { json: lockedRound };
        },
      },
      coverage,
      flavio,
    ]);

    await page.goto('/admin/rounds/r1');

    await expect(page.getByRole('heading', { name: 'Rodada 5' })).toBeVisible();
    await expect(tabLink(page, 'Resumo')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('Próximo passo')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finalizar rodada' })).toBeVisible();
    await expect(page.locator('app-round-results-editor')).toHaveCount(0);

    await tabLink(page, 'Jogos').click();
    await expect(page).toHaveURL(/\/admin\/rounds\/r1\?tab=matches$/);
    await expect(tabLink(page, 'Jogos')).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('app-round-results-editor')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finalizar rodada' })).toHaveCount(0);

    await tabLink(page, 'Palpites').click();
    await expect(page).toHaveURL(/\/admin\/rounds\/r1\?tab=predictions$/);
    await expect(page.getByRole('link', { name: 'Registrar palpites' })).toBeVisible();
    await expect(page.locator('.alert li', { hasText: 'Maria Souza' })).toBeVisible();

    await tabLink(page, 'Mensagens').click();
    await expect(page).toHaveURL(/\/admin\/rounds\/r1\?tab=messages$/);
    await expect(page.getByText('Mensagem para o grupo')).toBeVisible();

    // Back on Resumo the URL is bare again.
    await tabLink(page, 'Resumo').click();
    await expect(page).toHaveURL(/\/admin\/rounds\/r1$/);
    await expect(page.getByText('Próximo passo')).toBeVisible();

    expect(roundLoads).toBe(1);
  });

  test('an unknown tab falls back to Resumo', async ({ page }) => {
    await seedAuth(page, 'pt-BR');
    await installApi(page, [
      { method: 'GET', match: path('/rounds/r1'), respond: () => ({ json: lockedRound }) },
      coverage,
    ]);

    await page.goto('/admin/rounds/r1?tab=x');

    await expect(tabLink(page, 'Resumo')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('Próximo passo')).toBeVisible();
  });

  test('the open tab survives an action that reloads the round', async ({ page }) => {
    await seedAuth(page, 'pt-BR');
    let roundLoads = 0;
    await installApi(page, [
      {
        method: 'GET',
        match: path('/rounds/r1'),
        respond: () => {
          roundLoads++;
          return { json: lockedRound };
        },
      },
      coverage,
      {
        method: 'POST',
        match: path('/admin/rounds/r1/refresh-results'),
        respond: () => ({
          json: {
            message: 'Resultados atualizados com sucesso.',
            roundId: 'r1',
            provider: 'Manual',
            providerEnabled: false,
            updatedMatches: 0,
            unmatchedMatches: 0,
            finishedMatches: 0,
            inProgressMatches: 0,
            notStartedMatches: 2,
            postponedMatches: 0,
            cancelledMatches: 0,
            temporaryStandingsUpdatedAt: null,
          },
        }),
      },
    ]);

    await page.goto('/admin/rounds/r1?tab=matches');
    await page.getByRole('button', { name: /Atualizar resultados/ }).click();

    await expect(page.locator('.toast-body')).toHaveText('Resultados atualizados com sucesso.');
    await expect.poll(() => roundLoads).toBe(2);
    await expect(page).toHaveURL(/\/admin\/rounds\/r1\?tab=matches$/);
    await expect(tabLink(page, 'Jogos')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText(/Não iniciados:/)).toBeVisible();
    await expect(page.locator('app-round-results-editor')).toBeVisible();
  });

  test('the next step links straight to the tab that resolves it', async ({ page }) => {
    await seedAuth(page, 'pt-BR');
    await installApi(page, [
      { method: 'GET', match: path('/rounds/r1'), respond: () => ({ json: lockedRound }) },
      coverage,
      flavio,
    ]);

    await page.goto('/admin/rounds/r1');

    // Results are missing: the alert under "Próximo passo" leads to the tab that takes them.
    await expect(page.getByText('Faltam 2 de 2 resultados.')).toBeVisible();
    await page.getByRole('link', { name: 'Lançar resultados' }).click();
    await expect(page).toHaveURL(/\/admin\/rounds\/r1\?tab=matches$/);
    await expect(page.locator('app-round-results-editor')).toBeVisible();

    // …and the coverage line leads to who is missing.
    await tabLink(page, 'Resumo').click();
    await page.getByRole('link', { name: 'Ver quem falta' }).click();
    await expect(page).toHaveURL(/\/admin\/rounds\/r1\?tab=predictions$/);
    await expect(page.locator('.alert li', { hasText: 'Maria Souza' })).toBeVisible();
  });
});
