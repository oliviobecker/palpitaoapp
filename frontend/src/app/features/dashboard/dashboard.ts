import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { catchError, forkJoin, of, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { RoundStatus } from '@core/models/enums';
import {
  MyPredictions,
  Prediction,
  Round,
  RoundMatch,
  RoundResults,
  RoundSummary,
  Standing,
  TemporaryStandings,
} from '@core/models';
import { GroupContextService } from '@core/services/group-context.service';
import { PredictionsService } from '@core/services/predictions.service';
import { RoundsService } from '@core/services/rounds.service';
import { SeasonsService } from '@core/services/seasons.service';
import { StandingsService } from '@core/services/standings.service';
import { Countdown } from '@shared/components/countdown/countdown';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { ErrorState } from '@shared/components/error-state/error-state';
import { Icon } from '@shared/components/icon/icon';
import { Skeleton } from '@shared/components/skeleton/skeleton';
import { RoundLabelPipe } from '@shared/pipes/round-label.pipe';
import { compareRounds } from '@shared/utils/round-name.util';
import { deadlinePassed, predictionDeadlineIso } from '@shared/utils/deadline.util';
import { avatarColor, initials } from '@shared/utils/avatar.util';
import { competitionLabel, matchdayKey } from '@shared/utils/match.util';
import { LocalDatePipe } from '@shared/pipes/local-date.pipe';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-dashboard',
  imports: [
    RouterLink,
    LocalDatePipe,
    TranslatePipe,
    Countdown,
    EmptyState,
    ErrorState,
    Skeleton,
    Icon,
    RoundLabelPipe,
  ],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard implements OnInit, OnDestroy {
  private readonly roundsApi = inject(RoundsService);
  private readonly predictionsApi = inject(PredictionsService);
  private readonly standingsApi = inject(StandingsService);
  private readonly seasonsApi = inject(SeasonsService);
  protected readonly auth = inject(AuthService);
  private readonly group = inject(GroupContextService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly openRound = signal<Round | null>(null);
  /** Other rounds open at the same time — the second list of a week played in parts. */
  protected readonly otherOpenRounds = signal<RoundSummary[]>([]);
  /** The round in play (Locked): predictions closed, matches being played. */
  protected readonly liveRound = signal<RoundSummary | null>(null);
  protected readonly live = signal<TemporaryStandings | null>(null);
  /** The most recent scored round and its results, for "last round: N pts". */
  protected readonly lastRound = signal<RoundSummary | null>(null);
  protected readonly lastResults = signal<RoundResults | null>(null);
  protected readonly myPredictions = signal<MyPredictions | null>(null);
  protected readonly standings = signal<Standing[]>([]);
  protected readonly seasonName = signal<string | null>(null);

  protected readonly currentUserId = computed(() => this.auth.currentUser()?.id ?? null);
  protected readonly myStanding = computed(
    () => this.standings().find((s) => s.userId === this.currentUserId()) ?? null,
  );
  protected readonly topStandings = computed(() => this.standings().slice(0, 4));
  /** Points behind the leader; 0 when leading (or level with the leader). */
  protected readonly leaderGap = computed(() => {
    const me = this.myStanding();
    const leader = this.standings()[0];
    return me && leader ? Math.max(0, leader.totalPoints - me.totalPoints) : null;
  });

  protected readonly myLive = computed(
    () => this.live()?.standings.find((s) => s.userId === this.currentUserId()) ?? null,
  );
  protected readonly liveTotal = computed(() => {
    const l = this.live();
    return l ? l.computedMatches + l.remainingMatches : 0;
  });
  protected readonly lastPoints = computed(
    () =>
      this.lastResults()?.participants.find((p) => p.userId === this.currentUserId())
        ?.finalPoints ?? null,
  );

  protected readonly matchCount = computed(() => this.openRound()?.matches.length ?? 0);
  protected readonly predictionsDone = computed(
    () => this.myPredictions()?.predictions.length ?? 0,
  );
  protected readonly allPredicted = computed(
    () => this.matchCount() > 0 && this.predictionsDone() === this.matchCount(),
  );
  protected readonly progressPct = computed(() =>
    this.matchCount() > 0 ? Math.round((this.predictionsDone() / this.matchCount()) * 100) : 0,
  );
  protected readonly deadline = computed(() => predictionDeadlineIso(this.openRound()));

  protected readonly nextMatches = computed<RoundMatch[]>(() =>
    [...(this.openRound()?.matches ?? [])]
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .slice(0, 4),
  );

  // --- Live countdown -------------------------------------------------------
  private readonly now = signal(Date.now());
  private timer?: ReturnType<typeof setInterval>;
  /**
   * Whether the open round's mirror is already readable: live when the season allows
   * it, otherwise (admins only) once predictions close — the lock is manual, so the
   * mirror must not wait for it. Ticks with the countdown clock.
   */
  protected readonly canViewOpenMirror = computed(() => {
    const round = this.openRound();
    if (!round) return false;
    if (round.allowParticipantsToViewOthersPredictions === true) return true;
    return this.group.isGroupAdmin() && deadlinePassed(round, this.now());
  });

  // --- Per-match prediction lookup -----------------------------------------
  private readonly predictionMap = computed(() => {
    const map = new Map<string, Prediction>();
    for (const p of this.myPredictions()?.predictions ?? []) {
      map.set(p.roundMatchId, p);
    }
    return map;
  });
  protected predictionFor(matchId: string): Prediction | undefined {
    return this.predictionMap().get(matchId);
  }

  protected readonly initials = initials;
  protected readonly competitionLabel = competitionLabel;
  protected readonly matchdayKey = matchdayKey;

  /** First name only: the greeting is a hello, not a label. */
  protected readonly firstName = computed(
    () => this.auth.currentUser()?.name?.trim().split(/s+/)[0] ?? '',
  );
  /** "Group · Season" under the greeting; either part may be missing. */
  protected readonly contextLine = computed(() =>
    [this.group.groupName(), this.seasonName()].filter(Boolean).join(' · '),
  );
  protected readonly avatarColor = avatarColor;

  ngOnInit(): void {
    this.timer = setInterval(() => this.now.set(Date.now()), 1000);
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
    this.roundsApi
      .getAll()
      .pipe(
        switchMap((list) => {
          const [open, ...others] = list.filter((r) => r.status === RoundStatus.Published);
          this.otherOpenRounds.set(others);
          const newestFirst = [...list].sort((a, b) => compareRounds(b, a));
          const locked = newestFirst.find((r) => r.status === RoundStatus.Locked) ?? null;
          const scored = newestFirst.find((r) => r.status === RoundStatus.Scored) ?? null;
          this.liveRound.set(locked);
          this.lastRound.set(scored);

          // Standings belong to the group's active season (certame); deriving it
          // from rounds[0] picked the wrong certame when a group had more than one.
          return this.seasonsApi.getActive().pipe(
            switchMap((season) =>
              forkJoin({
                detail: open ? this.roundsApi.getById(open.id) : of(null),
                mine: open ? this.predictionsApi.getMine(open.id) : of(null),
                standings: season ? this.standingsApi.getStandings(season.id) : of([]),
                season: of(season),
                // Extras: the dashboard still works without them.
                live: locked
                  ? this.roundsApi.getTemporaryStandings(locked.id).pipe(catchError(() => of(null)))
                  : of(null),
                last: scored
                  ? this.roundsApi.getResults(scored.id).pipe(catchError(() => of(null)))
                  : of(null),
              }),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ detail, mine, standings, season, live, last }) => {
          this.live.set(live);
          this.lastResults.set(last);
          this.openRound.set(detail);
          this.myPredictions.set(mine);
          this.standings.set(standings);
          this.seasonName.set(season?.name ?? null);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }
}
