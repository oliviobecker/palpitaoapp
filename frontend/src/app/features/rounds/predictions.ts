import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';
import { HasUnsavedChanges } from '@core/guards/unsaved-changes.guard';
import { RoundStatus, TournamentType } from '@core/models/enums';
import { WORLD_CUP_FLAVIO_PHASES } from '@shared/utils/tournament-rules.util';
import { Round, RoundMatch, ScoringConfig } from '@core/models';
import { ToastService } from '@core/notifications/toast.service';
import { PredictionsService } from '@core/services/predictions.service';
import { RoundsService } from '@core/services/rounds.service';
import { ScoringConfigService } from '@core/services/scoring-config.service';
import { Countdown } from '@shared/components/countdown/countdown';
import { ErrorState } from '@shared/components/error-state/error-state';
import { Icon } from '@shared/components/icon/icon';
import { SkeletonList } from '@shared/components/skeleton/skeleton-list';
import { MatchStatusBadge } from '@shared/components/match-status-badge/match-status-badge';
import { MultiplierBadge } from '@shared/components/multiplier-badge/multiplier-badge';
import { PageHeader } from '@shared/components/page-header/page-header';
import { RoundLabelPipe } from '@shared/pipes/round-label.pipe';
import {
  deadlinePassed,
  predictionDeadline,
  predictionDeadlineIso,
} from '@shared/utils/deadline.util';
import {
  competitionLabel,
  computeMultiplier,
  isClassic,
  matchdayKey,
  phaseLabel,
} from '@shared/utils/match.util';
import { shortTeamName } from '@shared/utils/team-name.util';
import { LocalDatePipe } from '@shared/pipes/local-date.pipe';
import { groupMatchesByDay } from './predictions.util';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-predictions',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LocalDatePipe,
    TranslatePipe,
    Countdown,
    ErrorState,
    Icon,
    SkeletonList,
    MatchStatusBadge,
    MultiplierBadge,
    PageHeader,
    RoundLabelPipe,
  ],
  templateUrl: './predictions.html',
  styleUrl: './predictions.scss',
})
export class Predictions implements OnInit, OnDestroy, HasUnsavedChanges {
  private readonly route = inject(ActivatedRoute);
  private readonly roundsApi = inject(RoundsService);
  private readonly predictionsApi = inject(PredictionsService);
  private readonly scoringConfigApi = inject(ScoringConfigService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  // Multiplier/classic mirror the backend rules, using the season's config when loaded.
  protected readonly multiplier = (m: RoundMatch) => computeMultiplier(m, this.scoringConfig());
  protected readonly classic = (m: RoundMatch) => isClassic(m, this.scoringConfig());
  protected readonly phaseLabel = phaseLabel;
  protected readonly competitionLabel = competitionLabel;
  protected readonly matchdayKey = matchdayKey;

  protected readonly loading = signal(true);
  protected readonly round = signal<Round | null>(null);
  protected readonly matches = signal<RoundMatch[]>([]);
  /** The matches under one header per local calendar day; each entry keeps its form index. */
  protected readonly days = computed(() => groupMatchesByDay(this.matches()));
  protected readonly scoringConfig = signal<ScoringConfig | null>(null);

  /** Admin-only submission mode (from the round's season): participants can't submit. */
  protected readonly adminOnly = computed(
    () => this.round()?.allowParticipantsToSubmitPredictions === false,
  );
  /** World Cup certame (from the round's season): show the signed-prints notice. */
  protected readonly isWorldCup = computed(
    () => this.round()?.tournamentType === TournamentType.FifaWorldCup,
  );
  /** World Cup Flávio rule notice: the round has a match from the quarter-finals on. */
  protected readonly flavioActive = computed(
    () =>
      this.isWorldCup() && this.matches().some((m) => WORLD_CUP_FLAVIO_PHASES.includes(m.phase)),
  );
  /**
   * Whether the form accepts input. Recomputed against the 30s clock below, so a page
   * left open past the deadline locks itself instead of only failing on save.
   */
  protected readonly editable = computed(() => {
    const round = this.round();
    if (!round || this.adminOnly()) return false;
    return round.status === RoundStatus.Published && !deadlinePassed(round, this.now());
  });
  protected readonly error = signal(false);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  /** True right after an explicit save in this session — drives the success panel. */
  protected readonly justSaved = signal(false);
  /** Edits made since the last server submit (drives the unsaved-changes guard). */
  private readonly dirty = signal(false);
  /** Count of fully-filled (valid) match rows, for the status bar. */
  protected readonly filled = signal(0);
  protected readonly remaining = computed(() => Math.max(0, this.matches().length - this.filled()));
  protected readonly allFilled = computed(
    () => this.matches().length > 0 && this.filled() === this.matches().length,
  );
  protected readonly progressPct = computed(() => {
    const total = this.matches().length;
    return total > 0 ? Math.round((this.filled() / total) * 100) : 0;
  });

  // Deadline urgency: turns the countdown badge red within the final hour.
  private readonly now = signal(Date.now());
  private timer?: ReturnType<typeof setInterval>;
  protected readonly deadline = computed(() => predictionDeadlineIso(this.round()));
  protected readonly deadlineUrgent = computed(() => {
    const d = predictionDeadline(this.round());
    if (d === null || !this.editable()) return false;
    const ms = d - this.now();
    return ms > 0 && ms < 3_600_000;
  });

  /**
   * Locks the form the moment the deadline passes with the page open. Only ever
   * disables — `load()` owns enabling, after the controls exist.
   */
  private readonly lockOnDeadline = effect(() => {
    if (!this.editable() && this.form.length > 0 && this.form.enabled) {
      this.form.disable();
    }
  });
  private isEdit = false;
  protected roundId = '';

  protected readonly short = shortTeamName;

  protected readonly form = this.fb.array<FormGroup>([]);

  protected readonly blockedMessage = computed(() => {
    const r = this.round();
    if (!r) return '';
    // Admin-only mode shows its own dedicated notice, not the round-status warnings.
    if (this.adminOnly()) return '';
    switch (r.status) {
      case RoundStatus.Draft:
        return 'predictions.blockedDraft';
      case RoundStatus.Locked:
        return 'predictions.blockedLocked';
      case RoundStatus.Scored:
        return 'predictions.blockedScored';
      case RoundStatus.Cancelled:
        return 'predictions.blockedCancelled';
      default:
        return this.editable() ? '' : 'predictions.blockedDeadline';
    }
  });

  /** Whether the notice block has anything to show. */
  protected readonly hasNotices = computed(
    () => this.adminOnly() || !!this.blockedMessage() || this.flavioActive() || this.isWorldCup(),
  );

  ngOnInit(): void {
    this.roundId = this.route.snapshot.paramMap.get('id') ?? '';
    this.timer = setInterval(() => this.now.set(Date.now()), 30_000);
    this.load();
  }

  ngOnDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    // Rebuild from scratch so a retry doesn't duplicate the score controls.
    this.form.clear();
    this.form.enable();
    forkJoin({
      round: this.roundsApi.getById(this.roundId),
      mine: this.predictionsApi.getMine(this.roundId),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ round, mine }) => {
          const sorted = [...round.matches].sort(
            (a, b) => a.order - b.order || a.startsAt.localeCompare(b.startsAt),
          );
          this.round.set(round);
          this.matches.set(sorted);

          // Load the season ruleset so the pre-scoring multiplier badges reflect a
          // custom config (best-effort: falls back to the defaults if it fails).
          this.scoringConfigApi
            .get(round.seasonId)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({ next: (cfg) => this.scoringConfig.set(cfg), error: () => {} });

          // `editable` derives from the round + the clock; refresh the clock so a stale
          // tick can't leave the form open for up to 30s past the deadline.
          this.now.set(Date.now());
          this.isEdit = mine.predictions.length > 0;
          this.saved.set(this.isEdit);

          for (const match of sorted) {
            const existing = mine.predictions.find((p) => p.roundMatchId === match.id);
            this.form.push(
              this.fb.group({
                home: [
                  existing?.predictedHomeScore ?? null,
                  [Validators.required, Validators.min(0), Validators.pattern(/^\d+$/)],
                ],
                away: [
                  existing?.predictedAwayScore ?? null,
                  [Validators.required, Validators.min(0), Validators.pattern(/^\d+$/)],
                ],
              }),
            );
          }
          if (!this.editable()) {
            this.form.disable();
          } else {
            // Restore any unsaved local draft over the loaded server values.
            const draft = this.readDraft();
            if (draft) {
              this.applyDraft(draft);
              this.saved.set(false);
              this.dirty.set(true);
              this.toast.info(this.translate.instant('predictions.draftRestored'));
            }
          }
          this.recountFilled();
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }

  group(i: number): FormGroup {
    return this.form.at(i) as FormGroup;
  }

  /**
   * Keeps a score box to digits and, once a single digit is typed, moves on to the next box
   * (home → away → next match), so a round is filled without touching the screen. Two digits
   * ("10") stay put: the second keystroke lands in the same box.
   */
  onScoreInput(event: Event, i: number, side: 'home' | 'away'): void {
    const el = event.target as HTMLInputElement;
    const digits = el.value.replace(/\D/g, '').slice(0, 2);
    if (digits !== el.value) {
      el.value = digits;
      this.group(i).controls[side].setValue(digits === '' ? null : digits, { emitEvent: false });
    }
    this.onInput();
    if (digits.length === 1) {
      const boxes = Array.from(
        el.closest('form')?.querySelectorAll<HTMLInputElement>('.score-box') ?? [],
      );
      const next = boxes[boxes.indexOf(el) + 1];
      next?.focus();
      next?.select();
    }
  }

  onInput(): void {
    this.saved.set(false);
    this.justSaved.set(false);
    this.dirty.set(true);
    this.recountFilled();
    this.persistDraft();
  }

  /** Used by the unsaved-changes route guard: warn only while editable with pending edits. */
  hasUnsavedChanges(): boolean {
    return this.editable() && this.dirty();
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.toast.error(this.translate.instant('predictions.fillAll'));
      return;
    }

    const items = this.matches().map((match, i) => ({
      roundMatchId: match.id,
      predictedHomeScore: Number(this.group(i).value.home),
      predictedAwayScore: Number(this.group(i).value.away),
    }));

    this.saving.set(true);
    const request$ = this.isEdit
      ? this.predictionsApi.update(this.roundId, items)
      : this.predictionsApi.save(this.roundId, items);

    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.isEdit = true;
        this.saving.set(false);
        this.saved.set(true);
        this.justSaved.set(true);
        this.dirty.set(false);
        this.clearDraft();
        this.toast.success(this.translate.instant('predictions.savedToast'));
      },
      error: () => this.saving.set(false),
    });
  }

  // --- Local draft (no backend): keeps in-progress edits across navigations ---
  private draftKey(): string {
    return `palpitao.predraft.${this.roundId}`;
  }

  /** Recounts fully-valid rows so the status bar can show progress. */
  private recountFilled(): void {
    let n = 0;
    for (let i = 0; i < this.form.length; i++) {
      if (this.group(i).valid) n++;
    }
    this.filled.set(n);
  }

  private persistDraft(): void {
    if (!this.editable()) return;
    const draft: Record<string, { home: number | null; away: number | null }> = {};
    this.matches().forEach((m, i) => {
      const v = this.group(i).value as { home: number | null; away: number | null };
      draft[m.id] = { home: v.home ?? null, away: v.away ?? null };
    });
    try {
      localStorage.setItem(this.draftKey(), JSON.stringify(draft));
    } catch {
      /* storage unavailable — drafts are best-effort */
    }
  }

  private readDraft(): Record<string, { home: number | null; away: number | null }> | null {
    try {
      const raw = localStorage.getItem(this.draftKey());
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  private applyDraft(draft: Record<string, { home: number | null; away: number | null }>): void {
    this.matches().forEach((m, i) => {
      const d = draft[m.id];
      if (d) {
        this.group(i).patchValue({ home: d.home, away: d.away }, { emitEvent: false });
      }
    });
  }

  private clearDraft(): void {
    try {
      localStorage.removeItem(this.draftKey());
    } catch {
      /* noop */
    }
  }
}
