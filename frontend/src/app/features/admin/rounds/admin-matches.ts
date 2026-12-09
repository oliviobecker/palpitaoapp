import { AdminFixturesService } from '@core/services/admin/admin-fixtures.service';
import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';
import { Competition, MatchPhase, RoundStatus, TournamentType } from '@core/models/enums';
import { competitionsForType, phasesForType } from '@shared/utils/tournament-rules.util';
import { HasUnsavedChanges } from '@core/guards/unsaved-changes.guard';
import { Round, RoundMatch, ScoringConfig, Team } from '@core/models';
import { ConfirmService } from '@core/notifications/confirm.service';
import { ToastService } from '@core/notifications/toast.service';
import { MatchesService } from '@core/services/matches.service';
import { RoundsService } from '@core/services/rounds.service';
import { ScoringConfigService } from '@core/services/scoring-config.service';
import { TeamsService } from '@core/services/teams.service';
import {
  FixtureSelection,
  FixtureSelectionState,
} from '@shared/components/fixture-selection/fixture-selection';
import { ErrorState } from '@shared/components/error-state/error-state';
import { FormField } from '@shared/components/form-field/form-field';
import { Icon } from '@shared/components/icon/icon';
import { Loading } from '@shared/components/loading/loading';
import { MatchList } from '@shared/components/match-list/match-list';
import { MatchdaySummary } from '@shared/components/matchday-summary/matchday-summary';
import { PageHeader } from '@shared/components/page-header/page-header';
import { PeriodCalendar } from '@shared/components/period-calendar/period-calendar';
import { DayRange } from '@shared/components/period-calendar/period-calendar.util';
import { isoDateFromToday, toImportItem } from '@shared/utils/fixture.util';
import { adminRoundCrumbs } from '../shared/admin-crumbs.util';
import { parseMatchday } from './admin-matches.util';
import { FixtureSearchStore, isRangeInvalid } from './fixture-search.store';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin-matches',
  providers: [FixtureSearchStore],
  imports: [
    ReactiveFormsModule,
    TranslatePipe,
    FixtureSelection,
    ErrorState,
    FormField,
    Icon,
    Loading,
    MatchList,
    MatchdaySummary,
    PageHeader,
    PeriodCalendar,
  ],
  templateUrl: './admin-matches.html',
  styles: [
    `
      .vs-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 2.5rem;
        height: 2.5rem;
        border-radius: 50%;
        background: var(--inverse);
        color: var(--on-inverse);
        font-weight: 700;
        flex: none;
      }
      .flex-none {
        flex: none;
      }
    `,
  ],
})
export class AdminMatches implements OnInit, HasUnsavedChanges {
  private readonly route = inject(ActivatedRoute);
  private readonly roundsApi = inject(RoundsService);
  private readonly matchesApi = inject(MatchesService);
  private readonly teamsApi = inject(TeamsService);
  private readonly scoringApi = inject(ScoringConfigService);
  private readonly fixturesApi = inject(AdminFixturesService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly translate = inject(TranslateService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  private static readonly COMPETITION_LABELS: Record<Competition, string> = {
    [Competition.PremierLeague]: 'Premier League',
    [Competition.FACup]: 'FA Cup',
    [Competition.Championship]: 'Championship',
    [Competition.LeagueOne]: 'League One',
    [Competition.FifaWorldCup]: 'FIFA World Cup',
  };

  /**
   * Competitions/phases offered depend on the round's season certame type. A season with
   * the FA Cup turned off drops it — except while editing a match that already is an FA
   * Cup one, which stays editable (and would render an empty select otherwise).
   */
  protected readonly competitions = computed(() => {
    const round = this.round();
    const editing = round?.matches?.find((m) => m.id === this.editingId());
    const dropFaCup = round?.faCupEnabled === false && editing?.competition !== Competition.FACup;
    return competitionsForType(round?.tournamentType)
      .filter((value) => !dropFaCup || value !== Competition.FACup)
      .map((value) => ({ value, label: AdminMatches.COMPETITION_LABELS[value] }));
  });
  protected readonly phases = computed(() => phasesForType(this.round()?.tournamentType));
  private get isWorldCup(): boolean {
    return this.round()?.tournamentType === TournamentType.FifaWorldCup;
  }

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly saving = signal(false);
  protected readonly round = signal<Round | null>(null);
  protected readonly crumbs = computed(() =>
    adminRoundCrumbs(this.roundId, this.round(), 'matches'),
  );
  protected readonly teams = signal<Team[]>([]);
  /**
   * The season's ruleset, so the multiplier badges match a customised season. Best-effort:
   * without it the historical defaults apply.
   */
  protected readonly scoringConfig = signal<ScoringConfig | null>(null);
  protected readonly editingId = signal<string | null>(null);
  /**
   * Which form card is open above the list — none by default, so the page opens on the games.
   * An editable round with no game yet is the exception: it opens on the import, its next step.
   */
  protected readonly panel = signal<'add' | 'import' | null>(null);
  private readonly formCard = viewChild<ElementRef<HTMLElement>>('formCard');
  protected roundId = '';

  protected readonly editable = computed(() => {
    const s = this.round()?.status;
    return s === RoundStatus.Draft || s === RoundStatus.Published;
  });

  protected readonly leagueOneWarning = computed(() => {
    if (this.form.controls.competition.value !== Competition.LeagueOne) return false;
    const others = (this.round()?.matches ?? []).filter(
      (m) => m.competition === Competition.LeagueOne && m.id !== this.editingId(),
    );
    return others.length >= 1;
  });

  protected readonly form = this.fb.nonNullable.group({
    // Defaults are England; once the round (and its season type) loads they are
    // re-applied via resetForm() so a World Cup round starts on valid options.
    competition: [Competition.PremierLeague, Validators.required],
    phase: [MatchPhase.Regular, Validators.required],
    homeTeamId: ['', Validators.required],
    awayTeamId: ['', Validators.required],
    startsAt: ['', Validators.required],
    /** The competition's own round (Premier League matchday 15) — informational, optional. */
    competitionMatchday: [null as number | null, [Validators.min(1), Validators.max(99)]],
    manualMultiplierOverride: [null as number | null],
    manualMultiplierJustification: [''],
  });

  /** Tracks the selected competition so the team dropdowns can react to it. */
  private readonly selectedCompetition = toSignal(this.form.controls.competition.valueChanges, {
    initialValue: this.form.controls.competition.value,
  });

  /**
   * Clubs already on the match being edited. The catalogue is global and carries a
   * single current division, so a past season's round can hold a club that has since
   * been promoted, relegated, or dropped out of the three tracked divisions. Those
   * stay offered regardless of the selected competition — otherwise the select would
   * render without its own value and the effect below would blank the selection.
   */
  private readonly editingTeamIds = computed(() => {
    const editing = this.round()?.matches?.find((m) => m.id === this.editingId());
    return editing ? [editing.homeTeamId, editing.awayTeamId] : [];
  });

  /**
   * Clubs offered in the home/away dropdowns. For a tracked league division only
   * its clubs are shown; the FA Cup (drawing from every division) shows them all.
   */
  protected readonly filteredTeams = computed(() => {
    const comp = this.selectedCompetition();
    const all = this.teams();
    if (
      comp === Competition.PremierLeague ||
      comp === Competition.Championship ||
      comp === Competition.LeagueOne
    ) {
      const kept = new Set(this.editingTeamIds());
      return all.filter((t) => t.division === comp || kept.has(t.id));
    }
    return all;
  });

  constructor() {
    // When the competition changes, drop any selected club that no longer
    // belongs to the filtered list so a wrong-division team can't be submitted.
    effect(() => {
      const valid = new Set(this.filteredTeams().map((t) => t.id));
      const home = this.form.controls.homeTeamId;
      const away = this.form.controls.awayTeamId;
      if (home.value && !valid.has(home.value)) home.setValue('');
      if (away.value && !valid.has(away.value)) away.setValue('');
    });
  }

  // --- External fixture import (into this existing round) -----------------
  private readonly fixtureSearch = inject(FixtureSearchStore);
  protected readonly searching = this.fixtureSearch.searching;
  protected readonly searched = this.fixtureSearch.searched;
  protected readonly searchError = this.fixtureSearch.searchError;
  protected readonly importing = signal(false);
  protected readonly source = this.fixtureSearch.source;
  protected readonly fixtures = this.fixtureSearch.fixtures;
  protected readonly pool = this.fixtureSearch.pool;
  protected readonly selection = this.fixtureSearch.selection;

  protected readonly searchForm = this.fb.nonNullable.group({
    startDate: [''],
    endDate: [''],
  });
  protected readonly searchStart = toSignal(this.searchForm.controls.startDate.valueChanges, {
    initialValue: '',
  });
  protected readonly searchEnd = toSignal(this.searchForm.controls.endDate.valueChanges, {
    initialValue: '',
  });
  /** The weeks the import calendar shows. */
  private visible: DayRange | null = null;

  ngOnInit(): void {
    this.roundId = this.route.snapshot.paramMap.get('id') ?? '';
    this.fixtureSearch.setScope({ roundId: this.roundId });
    // Any period change — calendar or typed — re-filters the list, no search button needed.
    this.searchForm.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.applyPeriod());
    this.load();
  }

  /** Used by the unsaved-changes route guard. */
  hasUnsavedChanges(): boolean {
    return this.form.dirty && !this.saving();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    forkJoin({
      round: this.roundsApi.getById(this.roundId),
      teams: this.teamsApi.list(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ round, teams }) => {
          this.round.set(round);
          this.teams.set(teams);
          this.loadScoringConfig(round.seasonId);
          // Apply season-type-aware defaults to the (empty) add form.
          this.resetForm();
          // Default the import period to the round's own, otherwise to the next 8 days.
          const start = round.startDate?.slice(0, 10) ?? isoDateFromToday(0);
          const end = round.endDate?.slice(0, 10) ?? isoDateFromToday(8);
          this.searchForm.patchValue({ startDate: start, endDate: end });
          this.loading.set(false);
          if (this.editableStatus(round)) {
            this.panel.set(round.matches.length === 0 ? 'import' : null);
            this.applyPeriod();
          } else {
            this.panel.set(null);
          }
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }

  private editableStatus(round: Round): boolean {
    return round.status === RoundStatus.Draft || round.status === RoundStatus.Published;
  }

  reload(): void {
    this.roundsApi
      .getById(this.roundId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => this.round.set(r));
  }

  /** Best-effort: a failure just leaves the defaults in charge of the multipliers. */
  private loadScoringConfig(seasonId: string): void {
    this.scoringApi
      .get(seasonId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (config) => this.scoringConfig.set(config),
        error: () => this.scoringConfig.set(null),
      });
  }

  // --- External fixture import -------------------------------------------
  protected searchRangeInvalid(): boolean {
    const { startDate, endDate } = this.searchForm.getRawValue();
    return isRangeInvalid(startDate, endDate);
  }

  /** The import calendar shows other weeks: fetch them (once). */
  protected onVisible(range: DayRange): void {
    this.visible = range;
    this.fixtureSearch.ensureLoaded(range);
  }

  protected onPeriod(range: DayRange): void {
    this.searchForm.patchValue({ startDate: range.start, endDate: range.end });
  }

  /** Only while the import panel is open: a closed panel fetches nothing. */
  private applyPeriod(): void {
    if (this.panel() !== 'import') return;
    const { startDate, endDate } = this.searchForm.getRawValue();
    if (startDate && endDate && !isRangeInvalid(startDate, endDate)) {
      this.fixtureSearch.select({ start: startDate, end: endDate });
    }
  }

  protected onSelection(state: FixtureSelectionState): void {
    this.selection.set(state);
  }

  protected async importSelected(): Promise<void> {
    const state = this.selection();
    if (state.items.length === 0 || !state.canSave) return;
    if (
      state.mixedMatchdays &&
      !(await this.confirm.ask(
        this.translate.instant('fixtures.mixedConfirm', { list: state.mixedMatchdays }),
        {
          title: this.translate.instant('fixtures.mixedConfirmTitle'),
          confirmText: this.translate.instant('fixtures.mixedConfirmOk'),
        },
      ))
    ) {
      return;
    }
    this.importing.set(true);
    this.fixturesApi
      .importFixtures(this.roundId, {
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
          this.importing.set(false);
          this.panel.set(null);
          // The "already added" flags are stale now: fetch the weeks again next time.
          this.fixtureSearch.reset();
          if (this.visible) this.fixtureSearch.ensureLoaded(this.visible);
          this.applyPeriod();
          this.reload();
        },
        error: () => this.importing.set(false),
      });
  }

  protected openAdd(): void {
    this.resetForm();
    this.panel.set('add');
  }

  /** Leaving the add form for the import drops what was typed, so the guard has nothing to keep. */
  protected openImport(): void {
    this.resetForm();
    this.panel.set('import');
    this.applyPeriod();
  }

  protected closePanel(): void {
    this.resetForm();
    this.panel.set(null);
  }

  edit(m: RoundMatch): void {
    this.panel.set('add');
    // The card sits above the list: bring it back when the edit started from a game far down.
    setTimeout(() => this.formCard()?.nativeElement.scrollIntoView?.({ block: 'nearest' }));
    this.editingId.set(m.id);
    this.form.setValue({
      competition: m.competition,
      phase: m.phase,
      homeTeamId: m.homeTeamId,
      awayTeamId: m.awayTeamId,
      startsAt: m.startsAt.substring(0, 16),
      competitionMatchday: m.competitionMatchday ?? null,
      manualMultiplierOverride: m.manualMultiplierOverride ?? null,
      manualMultiplierJustification: m.manualMultiplierJustification ?? '',
    });
  }

  resetForm(): void {
    this.editingId.set(null);
    this.form.reset({
      competition: this.isWorldCup ? Competition.FifaWorldCup : Competition.PremierLeague,
      phase: this.isWorldCup ? MatchPhase.WorldCupGroupStage : MatchPhase.Regular,
      homeTeamId: '',
      awayTeamId: '',
      startsAt: '',
      competitionMatchday: null,
      manualMultiplierOverride: null,
      manualMultiplierJustification: '',
    });
  }

  /**
   * True when a manual multiplier override is set but the (required) justification
   * is still empty. Drives the invalid-feedback and disables Save, so the rule is
   * visible up front instead of only as a toast at submit time.
   */
  justificationMissing(): boolean {
    const { manualMultiplierOverride, manualMultiplierJustification } = this.form.controls;
    return (
      manualMultiplierOverride.value != null && !(manualMultiplierJustification.value ?? '').trim()
    );
  }

  save(): void {
    const v = this.form.getRawValue();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (v.homeTeamId === v.awayTeamId) {
      this.toast.error(this.translate.instant('adminMatches.sameTeam'));
      return;
    }
    if (v.manualMultiplierOverride != null && !v.manualMultiplierJustification.trim()) {
      this.toast.error(this.translate.instant('adminMatches.needJustification'));
      return;
    }

    const body = {
      competition: v.competition,
      phase: v.phase,
      homeTeamId: v.homeTeamId,
      awayTeamId: v.awayTeamId,
      startsAt: v.startsAt,
      competitionMatchday: v.competitionMatchday ?? null,
      manualMultiplierOverride: v.manualMultiplierOverride,
      manualMultiplierJustification: v.manualMultiplierJustification || null,
    };

    this.saving.set(true);
    const id = this.editingId();
    const request$ = id
      ? this.matchesApi.update(id, body)
      : this.roundsApi.addMatch(this.roundId, body);
    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.toast.success(this.translate.instant('adminMatches.saved'));
        this.saving.set(false);
        this.closePanel();
        this.reload();
      },
      error: () => this.saving.set(false),
    });
  }

  /**
   * Sets only the competition's own round of a match, for a round whose matches are closed to
   * a full edit (the scored rounds predate the field). Blank clears it.
   */
  async editMatchday(m: RoundMatch): Promise<void> {
    const typed = await this.confirm.askWithInput(
      this.translate.instant('adminMatches.setMatchdayPrompt', {
        home: m.homeTeamName,
        away: m.awayTeamName,
      }),
      {
        title: this.translate.instant('adminMatches.setMatchday'),
        confirmText: this.translate.instant('common.save'),
        inputLabel: this.translate.instant('adminMatches.setMatchday'),
        required: false,
      },
    );
    if (typed === null) return;
    const matchday = parseMatchday(typed);
    if (matchday === undefined) {
      this.toast.error(this.translate.instant('adminMatches.matchdayInvalid'));
      return;
    }
    this.matchesApi
      .setCompetitionMatchday(m.id, matchday)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.toast.success(this.translate.instant('adminMatches.matchdaySaved'));
          this.reload();
        },
      });
  }

  async remove(m: RoundMatch): Promise<void> {
    const ok = await this.confirm.ask(
      this.translate.instant('adminMatches.confirmRemove', {
        home: m.homeTeamName,
        away: m.awayTeamName,
      }),
      {
        title: this.translate.instant('common.remove'),
        confirmText: this.translate.instant('common.remove'),
        danger: true,
      },
    );
    if (ok) {
      this.matchesApi
        .remove(m.id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.toast.success(this.translate.instant('adminMatches.removed'));
            this.reload();
          },
        });
    }
  }
}
