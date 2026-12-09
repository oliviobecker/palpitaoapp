import { AdminFixturesService } from '@core/services/admin/admin-fixtures.service';
import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';
import { HasUnsavedChanges } from '@core/guards/unsaved-changes.guard';
import { LanguageService } from '@core/i18n/language.service';
import { RoundSummary, Season } from '@core/models';
import { ConfirmService } from '@core/notifications/confirm.service';
import { ToastService } from '@core/notifications/toast.service';
import { RoundsService } from '@core/services/rounds.service';
import { SeasonsService } from '@core/services/seasons.service';
import {
  FixtureSelection,
  FixtureSelectionState,
} from '@shared/components/fixture-selection/fixture-selection';
import { FormField } from '@shared/components/form-field/form-field';
import { Icon } from '@shared/components/icon/icon';
import { PageHeader } from '@shared/components/page-header/page-header';
import { PeriodCalendar } from '@shared/components/period-calendar/period-calendar';
import {
  DayRange,
  buildMatchdays,
  defaultPeriod,
  lastRoundEnd,
} from '@shared/components/period-calendar/period-calendar.util';
import { RoundLabelPipe } from '@shared/pipes/round-label.pipe';
import { isoDateFromToday, localIsoDate, toImportItem } from '@shared/utils/fixture.util';
import { joinPreview, ordinalRoundName } from '@shared/utils/round-name.util';
import { FixtureSearchStore, isRangeInvalid } from './fixture-search.store';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin-round-form',
  providers: [FixtureSearchStore],
  imports: [
    ReactiveFormsModule,
    TranslatePipe,
    FixtureSelection,
    FormField,
    Icon,
    PageHeader,
    PeriodCalendar,
    RoundLabelPipe,
  ],
  templateUrl: './admin-round-form.html',
})
export class AdminRoundForm implements OnInit, HasUnsavedChanges {
  private readonly seasonsApi = inject(SeasonsService);
  private readonly roundsApi = inject(RoundsService);
  private readonly fixturesApi = inject(AdminFixturesService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly fb = inject(FormBuilder);
  private readonly translate = inject(TranslateService);
  private readonly language = inject(LanguageService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly seasons = signal<Season[]>([]);
  private readonly rounds = signal<RoundSummary[]>([]);
  /** While true, the title auto-follows the number ("Primeira Rodada", …). */
  private autoTitle = true;
  protected readonly saving = signal(false);
  private readonly fixtureSearch = inject(FixtureSearchStore);
  protected readonly searching = this.fixtureSearch.searching;
  protected readonly searched = this.fixtureSearch.searched;
  protected readonly searchError = this.fixtureSearch.searchError;
  protected readonly source = this.fixtureSearch.source;
  protected readonly fixtures = this.fixtureSearch.fixtures;
  protected readonly pool = this.fixtureSearch.pool;
  protected readonly selection = this.fixtureSearch.selection;

  protected readonly form = this.fb.nonNullable.group({
    seasonId: ['', Validators.required],
    number: [1, [Validators.required, Validators.min(1)]],
    /** Play the new round as the next part of the previous round ("10.2"). */
    joinPreviousWeek: [false],
    title: [''],
    // Filled by the calendar: the first window of games after the last round, until the admin
    // picks (or types) another period.
    startDate: ['', Validators.required],
    endDate: ['', Validators.required],
  });

  protected readonly startDate = toSignal(this.form.controls.startDate.valueChanges, {
    initialValue: '',
  });
  protected readonly endDate = toSignal(this.form.controls.endDate.valueChanges, {
    initialValue: '',
  });
  private readonly seasonId = toSignal(this.form.controls.seasonId.valueChanges, {
    initialValue: '',
  });
  /** The season's rounds already created, marked on the calendar. */
  protected readonly seasonRounds = computed(() =>
    this.rounds().filter((r) => r.seasonId === this.seasonId()),
  );
  /** Once the admin picks or types a period, the default no longer moves it. */
  private periodChosen = false;
  /** The weeks the calendar shows, fetched whenever the scope (season) changes. */
  private visible: DayRange | null = null;

  constructor() {
    // Keep the name in sync with the number while it's still auto-generated.
    this.form.controls.number.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.refreshAutoTitle());
    // A part takes the name of the round it joins ("Décima Rodada" for 10.2).
    this.form.controls.joinPreviousWeek.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.refreshAutoTitle());
    // A manual edit of the name stops the auto-sync.
    this.form.controls.title.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.autoTitle = false;
    });
    // Re-number sequentially whenever the season changes, and refresh the suggestions:
    // the search is scoped to the season's certame, so they differ per season.
    this.form.controls.seasonId.valueChanges.pipe(takeUntilDestroyed()).subscribe((seasonId) => {
      this.applyNextNumber(seasonId);
      this.fixtureSearch.setScope({ seasonId: seasonId || undefined });
      if (this.visible) this.fixtureSearch.ensureLoaded(this.visible);
      this.applyPeriod();
    });
    // Any period change — calendar or typed — re-filters the list, no search button needed.
    this.form.controls.startDate.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.applyPeriod());
    this.form.controls.endDate.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.applyPeriod());
    // Until the admin picks, the period follows the first window of games after the last round.
    effect(() => {
      const pool = this.pool();
      const rounds = this.seasonRounds();
      if (this.fixtureSearch.searching() || this.periodChosen) return;
      untracked(() => this.applyDefaultPeriod(pool, rounds));
    });
  }

  ngOnInit(): void {
    forkJoin({ seasons: this.seasonsApi.list(), rounds: this.roundsApi.getAll() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ seasons, rounds }) => {
        this.seasons.set(seasons);
        this.rounds.set(Array.isArray(rounds) ? rounds : []);
        const active = seasons.find((s) => s.isActive);
        if (active) {
          // Cascades: seasonId → next number → auto name → the season's fixtures.
          this.form.patchValue({ seasonId: active.id });
        } else {
          this.applyNextNumber('');
          // No season to scope by, but the calendar's weeks are still worth fetching.
          if (this.visible) this.fixtureSearch.ensureLoaded(this.visible);
        }
      });
  }

  /** Used by the unsaved-changes route guard (fixtures picked or fields edited). */
  hasUnsavedChanges(): boolean {
    if (this.saving()) return false;
    return this.form.dirty || this.selection().items.length > 0;
  }

  /** Next sequential number for a season = highest existing + 1 (or 1). */
  private applyNextNumber(seasonId: string): void {
    const numbers = this.rounds()
      .filter((r) => r.seasonId === seasonId)
      .map((r) => r.number);
    const next = numbers.length ? Math.max(...numbers) + 1 : 1;
    this.form.controls.number.setValue(next, { emitEvent: false });
    this.refreshAutoTitle();
  }

  /**
   * Where the new round lands when played in the previous round's week — the same rule the
   * server applies — or null when the season has no previous round to join.
   */
  protected joinTarget(): { number: number; part: number; scored: boolean } | null {
    const { seasonId, number } = this.form.getRawValue();
    return joinPreview(
      this.rounds().filter((r) => r.seasonId === seasonId),
      number,
    );
  }

  /** The default name follows the number — or, for a part, the round it joins. */
  private refreshAutoTitle(): void {
    if (!this.autoTitle) return;
    const { number, joinPreviousWeek } = this.form.getRawValue();
    const n = (joinPreviousWeek ? this.joinTarget()?.number : null) ?? number;
    if (n) {
      this.form.controls.title.setValue(ordinalRoundName(n, this.language.current()), {
        emitEvent: false,
      });
    }
  }

  // --- Period -------------------------------------------------------------
  /** The calendar shows other weeks: fetch them (once). */
  protected onVisible(range: DayRange): void {
    this.visible = range;
    if (this.seasons().length > 0) this.fixtureSearch.ensureLoaded(range);
  }

  /** A tap, a suggestion or an "include" on the calendar. */
  protected onPeriod(range: DayRange): void {
    this.periodChosen = true;
    this.form.patchValue({ startDate: range.start, endDate: range.end });
    this.form.markAsDirty();
  }

  /** Typed dates count as the admin's choice too. */
  protected onTypedDate(): void {
    this.periodChosen = true;
  }

  private applyDefaultPeriod(
    pool: Parameters<typeof buildMatchdays>[0],
    rounds: readonly RoundSummary[],
  ): void {
    if (!this.visible) return;
    const today = localIsoDate(new Date());
    const found = defaultPeriod(buildMatchdays(pool), lastRoundEnd(rounds), today);
    const { startDate, endDate } = this.form.getRawValue();
    const range = found ?? (startDate ? null : { start: today, end: isoDateFromToday(10) });
    if (range && (range.start !== startDate || range.end !== endDate)) {
      this.form.patchValue({ startDate: range.start, endDate: range.end });
    }
  }

  private applyPeriod(): void {
    const { startDate, endDate } = this.form.getRawValue();
    if (startDate && endDate && !isRangeInvalid(startDate, endDate)) {
      this.fixtureSearch.select({ start: startDate, end: endDate });
    }
  }

  protected dateRangeInvalid(): boolean {
    const { startDate, endDate } = this.form.getRawValue();
    return isRangeInvalid(startDate, endDate);
  }

  protected onSelection(state: FixtureSelectionState): void {
    this.selection.set(state);
  }

  // --- Save ---------------------------------------------------------------
  protected async save(): Promise<void> {
    const state = this.selection();
    if (this.form.invalid || this.dateRangeInvalid() || !state.canSave) {
      this.form.markAllAsTouched();
      return;
    }
    if (state.mixedMatchdays && !(await this.confirmMixed(state.mixedMatchdays))) return;
    this.saving.set(true);
    const { seasonId, number, joinPreviousWeek, title, startDate, endDate } =
      this.form.getRawValue();
    this.roundsApi
      .create({
        seasonId,
        number,
        title: title || null,
        startDate: `${startDate}T00:00:00`,
        endDate: `${endDate}T23:59:59`,
        // Hidden once there is nothing to join (another season picked): never sent stale.
        joinPreviousWeek: joinPreviousWeek && this.joinTarget() !== null,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (round) => {
          if (state.items.length === 0) {
            // No fixtures picked/found — land on the manual add/edit screen.
            this.toast.success(this.translate.instant('roundForm.created'));
            this.router.navigate(['/admin/rounds', round.id, 'matches']);
            return;
          }
          this.fixturesApi
            .importFixtures(round.id, {
              fixtures: state.items.map(toImportItem),
              leagueOneJustification: state.leagueOneJustification,
            })
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (res) => {
                this.toast.success(
                  this.translate.instant('fixtures.importedToast', {
                    imported: res.importedCount,
                    skipped: res.skippedDuplicateCount,
                  }),
                );
                this.router.navigate(['/admin/rounds', round.id]);
              },
              error: () => {
                // Round was created; let the admin finish on the detail screen.
                this.saving.set(false);
                this.router.navigate(['/admin/rounds', round.id]);
              },
            });
        },
        error: () => this.saving.set(false),
      });
  }

  /** Matches from two rounds of one competition (PL 16 and 17) need the admin's yes. */
  private confirmMixed(list: string): Promise<boolean> {
    return this.confirm.ask(this.translate.instant('fixtures.mixedConfirm', { list }), {
      title: this.translate.instant('fixtures.mixedConfirmTitle'),
      confirmText: this.translate.instant('fixtures.mixedConfirmOk'),
    });
  }
}
