import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FixtureCandidate } from '@core/models';
import { AdminFixturesService } from '@core/services/admin/admin-fixtures.service';
import { FixtureSelectionState } from '@shared/components/fixture-selection/fixture-selection';
import {
  DayRange,
  addDays,
  fixtureDay,
  monthGrid,
  monthOf,
} from '@shared/components/period-calendar/period-calendar.util';

/** Who the search is for: the round being edited, or the season of the round being created. */
export interface FixtureScope {
  roundId?: string;
  seasonId?: string;
}

/**
 * The external-fixture search shared by the round form (a round being created, scoped by its
 * season) and the round's match editor (scoped by the round). The calendar asks for whole weeks
 * at a time; they are fetched once into a pool, and the chosen period is then a filter over it,
 * so picking days never waits on the network. Provided per component, so each page gets its own
 * and it is torn down with it.
 */
@Injectable()
export class FixtureSearchStore {
  private readonly fixturesApi = inject(AdminFixturesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly searching = signal(false);
  /** True once a period was chosen and the fixtures of it are known. */
  readonly searched = signal(false);
  /** True when the last fetch failed (source down) — show the manual fallback hint. */
  readonly searchError = signal(false);
  readonly source = signal('');
  /** Every fixture fetched so far, for the calendar. */
  readonly pool = signal<FixtureCandidate[]>([]);
  /** The fixtures of the chosen period, for the picker. */
  readonly fixtures = signal<FixtureCandidate[]>([]);
  readonly selection = signal<FixtureSelectionState>({
    items: [],
    leagueOneJustification: null,
    canSave: true,
    mixedMatchdays: '',
  });

  private scope: FixtureScope = {};
  private loaded: DayRange[] = [];
  /** Fetched or on the way: a second ask for the same days waits for the first. */
  private requested: DayRange[] = [];
  private pending = 0;
  private period: DayRange | null = null;

  /** A new scope (another season) drops what was fetched for the old one. */
  setScope(scope: FixtureScope): void {
    if (scope.roundId === this.scope.roundId && scope.seasonId === this.scope.seasonId) return;
    this.scope = { ...scope };
    this.reset();
  }

  /** Forgets the fetched fixtures (their "already added" flags are stale after an import). */
  reset(): void {
    this.loaded = [];
    this.requested = [];
    this.pool.set([]);
    this.fixtures.set([]);
    this.searched.set(false);
    this.searchError.set(false);
  }

  /** Makes sure the fixtures of these days are fetched (silently: no error toast). */
  ensureLoaded(range: DayRange): void {
    if (covers(this.requested, range)) return;
    this.requested.push({ ...range });
    this.pending++;
    this.searching.set(true);
    this.searchError.set(false);
    const scope = this.scope;
    this.fixturesApi
      .searchFixtures(
        { startDate: `${range.start}T00:00:00`, endDate: `${range.end}T23:59:59`, ...scope },
        { silent: true },
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (scope === this.scope) {
            this.loaded.push({ ...range });
            this.merge(res.fixtures ?? []);
            this.source.set(res.source);
            this.apply();
          }
          this.done();
        },
        error: () => {
          if (scope === this.scope) {
            this.searchError.set(true);
            this.requested = this.requested.filter(
              (r) => r.start !== range.start || r.end !== range.end,
            );
          }
          this.done();
        },
      });
  }

  /**
   * The period the admin chose: its fixtures become the picker's list. Days not fetched yet are
   * asked for in whole calendar months, the weeks the calendar is about to show anyway.
   */
  select(range: DayRange): void {
    this.period = { ...range };
    if (!covers(this.loaded, range)) {
      this.ensureLoaded({
        start: monthGrid(monthOf(range.start))[0],
        end: monthGrid(monthOf(range.end)).at(-1)!,
      });
    }
    this.apply();
  }

  private apply(): void {
    const period = this.period;
    if (!period || !covers(this.loaded, period)) return;
    this.fixtures.set(
      this.pool().filter((f) => {
        const day = fixtureDay(f);
        return day >= period.start && day <= period.end;
      }),
    );
    this.searched.set(true);
  }

  private merge(found: FixtureCandidate[]): void {
    const byId = new Map(this.pool().map((f) => [f.externalId, f]));
    for (const f of found) byId.set(f.externalId, f);
    this.pool.set([...byId.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
  }

  private done(): void {
    this.pending = Math.max(0, this.pending - 1);
    this.searching.set(this.pending > 0);
  }
}

/** True when every day of the range lies in one of the ranges. */
function covers(ranges: readonly DayRange[], range: DayRange): boolean {
  for (let d = range.start; d <= range.end; d = addDays(d, 1)) {
    if (!ranges.some((r) => r.start <= d && d <= r.end)) return false;
  }
  return true;
}

/** True when both dates are set and the range runs backwards. */
export function isRangeInvalid(startDate: string, endDate: string): boolean {
  return !!startDate && !!endDate && endDate < startDate;
}
