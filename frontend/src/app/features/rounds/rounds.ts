import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { RoundStatus } from '@core/models/enums';
import { RoundSummary } from '@core/models';
import { RoundsService } from '@core/services/rounds.service';
import { PredictionsService } from '@core/services/predictions.service';
import { GroupContextService } from '@core/services/group-context.service';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { ErrorState } from '@shared/components/error-state/error-state';
import { Countdown } from '@shared/components/countdown/countdown';
import { Icon } from '@shared/components/icon/icon';
import { PageHeader } from '@shared/components/page-header/page-header';
import { SkeletonList } from '@shared/components/skeleton/skeleton-list';
import { RoundLabelPipe } from '@shared/pipes/round-label.pipe';
import {
  deadlinePassed,
  predictionDeadline,
  predictionDeadlineIso,
} from '@shared/utils/deadline.util';
import { compareRounds } from '@shared/utils/round-name.util';
import { LocalDatePipe } from '@shared/pipes/local-date.pipe';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-rounds',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    LocalDatePipe,
    TranslatePipe,
    EmptyState,
    ErrorState,
    Countdown,
    PageHeader,
    SkeletonList,
    Icon,
    RoundLabelPipe,
  ],
  templateUrl: './rounds.html',
  styles: `
    .round-row {
      color: inherit;
      text-decoration: none;
    }
    .round-row:hover {
      background: var(--surface-2);
    }
    .round-sublink {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      margin-top: 0.75rem;
      font-size: 0.85rem;
      font-weight: 600;
      text-decoration: none;
    }
    .round-sublink--row {
      margin: -0.25rem 1rem 0.75rem;
    }
    .flex-none {
      flex: none;
    }
  `,
})
export class Rounds implements OnInit {
  private readonly roundsApi = inject(RoundsService);
  private readonly predictionsApi = inject(PredictionsService);
  private readonly translate = inject(TranslateService);

  /** Predictions already sent per open round (by id), for the button label. */
  protected readonly sentByRound = signal<Record<string, number>>({});

  /**
   * The participant's view of a round: open (can still predict), live (predictions closed,
   * matches being played or awaiting scoring) or final (scored). Admin statuses such as
   * "Published" or "Locked" mean nothing to a participant.
   */
  protected phaseOf(round: RoundSummary): 'open' | 'live' | 'final' {
    if (round.status === RoundStatus.Scored) return 'final';
    if (round.status === RoundStatus.Published && !deadlinePassed(round)) return 'open';
    return 'live';
  }

  protected phaseClass(phase: 'open' | 'live' | 'final'): string {
    return phase === 'open' ? 'published' : phase === 'live' ? 'locked' : 'scored';
  }

  /** "Predict" → "Continue predictions (6/10)" → "Edit predictions", by what was sent. */
  protected predictLabel(round: RoundSummary): string {
    const sent = this.sentByRound()[round.id] ?? 0;
    if (sent === 0) return this.translate.instant('rounds.predict');
    if (sent >= round.matchCount) return this.translate.instant('dashboard.editPredictions');
    return this.translate.instant('rounds.continueProgress', {
      done: sent,
      total: round.matchCount,
    });
  }
  protected readonly group = inject(GroupContextService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly RoundStatus = RoundStatus;

  statusKey(status: RoundStatus): string {
    return status.toLowerCase();
  }

  /** Prediction deadline (one minute before the first kickoff), for the card's countdown. */
  deadlineOf(round: RoundSummary): string | null {
    return predictionDeadlineIso(round);
  }

  /** Deadline within the final hour — used to flag the card's countdown as urgent. */
  isDeadlineUrgent(round: RoundSummary): boolean {
    const deadline = predictionDeadline(round);
    if (deadline === null) return false;
    const ms = deadline - Date.now();
    return ms > 0 && ms < 3_600_000;
  }

  /** Mirror is offered when the round's season allows it, or to group admins. */
  canViewOthers(round: RoundSummary): boolean {
    return round.allowParticipantsToViewOthersPredictions === true || this.group.isGroupAdmin();
  }

  /**
   * Whether an open round's mirror is already readable: the season flag releases it
   * live (from publication), and otherwise it opens on its own once predictions close
   * — the lock is manual, so the mirror must not wait for it.
   */
  canViewOpenMirror(round: RoundSummary): boolean {
    if (round.allowParticipantsToViewOthersPredictions === true) return true;
    return this.canViewOthers(round) && deadlinePassed(round);
  }

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly rounds = signal<RoundSummary[]>([]);

  // Participants only care about published/locked/scored rounds, newest first.
  protected readonly visible = computed(() =>
    this.rounds()
      .filter((r) => r.status !== RoundStatus.Draft && r.status !== RoundStatus.Cancelled)
      .sort((a, b) => compareRounds(b, a)),
  );

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.roundsApi
      .getAll()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          this.rounds.set(list);
          this.loading.set(false);
          this.loadProgress(list);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }

  /** Best-effort: without it the open round simply reads "Predict". */
  private loadProgress(list: RoundSummary[]): void {
    const open = list.filter((r) => this.phaseOf(r) === 'open');
    if (open.length === 0) return;
    forkJoin(
      open.map((r) =>
        this.predictionsApi.getMine(r.id).pipe(
          map((mine) => [r.id, mine.predictions.length] as const),
          catchError(() => of([r.id, 0] as const)),
        ),
      ),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((pairs) => this.sentByRound.set(Object.fromEntries(pairs)));
  }
}
