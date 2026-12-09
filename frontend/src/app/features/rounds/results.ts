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
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { forkJoin, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { ScoreCategory } from '@core/models/enums';
import {
  MatchScore,
  MyPredictions,
  RoundResultMatch,
  RoundResults,
  ScoringBasePoints,
} from '@core/models';
import { ScoringConfigService } from '@core/services/scoring-config.service';
import { RoundsService } from '@core/services/rounds.service';
import { PredictionsService } from '@core/services/predictions.service';
import { competitionLabel, matchdayKey, phaseLabel } from '@shared/utils/match.util';
import { roundLabel } from '@shared/utils/round-name.util';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { ErrorState } from '@shared/components/error-state/error-state';
import { Icon } from '@shared/components/icon/icon';
import { PageHeader } from '@shared/components/page-header/page-header';
import { SkeletonList } from '@shared/components/skeleton/skeleton-list';
import { MultiplierBadge } from '@shared/components/multiplier-badge/multiplier-badge';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-results',
  imports: [
    TranslatePipe,
    RouterLink,
    EmptyState,
    ErrorState,
    Icon,
    PageHeader,
    SkeletonList,
    MultiplierBadge,
  ],
  templateUrl: './results.html',
  // A reading column on desktop instead of a full-width row per match.
  styles: `
    :host {
      display: block;
      max-width: 720px;
      margin-inline: auto;
    }
    /* Outcome at a glance: an icon in a small circle, before any number is read. */
    .result-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 1.6rem;
      height: 1.6rem;
      margin-top: 0.1rem;
      border-radius: 50%;
      color: var(--muted);
      background: var(--surface-2);
    }
    .result-icon--exact {
      color: var(--bs-link-color);
      background: var(--accent-soft);
    }
    .result-icon--column {
      color: var(--amber-ink);
      background: rgba(245, 158, 11, 0.16);
    }
    .result-pts {
      font-size: var(--fs-lg);
      font-weight: 700;
      line-height: 1.2;
    }
    .result-pts--zero {
      color: var(--muted);
    }
    .flex-none {
      flex: none;
    }
  `,
})
export class Results implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly roundsApi = inject(RoundsService);
  private readonly predictionsApi = inject(PredictionsService);
  private readonly scoringApi = inject(ScoringConfigService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly roundId = signal('');
  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly results = signal<RoundResults | null>(null);
  protected readonly mine = signal<MyPredictions | null>(null);

  protected readonly scored = computed(() => (this.results()?.participants.length ?? 0) > 0);
  protected readonly me = computed(
    () =>
      this.results()?.participants.find((p) => p.userId === this.auth.currentUser()?.id) ?? null,
  );
  protected readonly matches = computed<RoundResultMatch[]>(() => this.results()?.matches ?? []);
  protected readonly phaseLabel = phaseLabel;
  protected readonly competitionLabel = competitionLabel;
  protected readonly matchdayKey = matchdayKey;
  /** "12" or "10.2": known once the round itself arrives (it follows the results). */
  protected readonly roundNo = signal('');
  /** The season's base points, for the "how it's scored" note (hidden when unavailable). */
  protected readonly basePoints = signal<ScoringBasePoints | null>(null);

  /** Position in this round, hits and exact scores — the headline before the per-match rows. */
  protected readonly summary = computed(() => {
    const results = this.results();
    const me = this.me();
    if (!results || !me) return null;
    const scores = me.matchScores;
    return {
      position: me.wasAbsent
        ? 0
        : 1 + results.participants.filter((p) => p.finalPoints > me.finalPoints).length,
      total: results.participants.length,
      hits: scores.filter((s) => s.finalPoints > 0).length,
      matches: results.matches.length,
      exact: scores.filter((s) => s.isExactScore).length,
    };
  });

  /** exact = right score, column = right winner/draw only, miss = nothing. */
  protected outcome(matchId: string): 'exact' | 'column' | 'miss' {
    const s = this.score(matchId);
    if (!s || s.finalPoints <= 0) return 'miss';
    return s.isExactScore ? 'exact' : 'column';
  }

  ngOnInit(): void {
    this.roundId.set(this.route.snapshot.paramMap.get('id') ?? '');
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    forkJoin({
      results: this.roundsApi.getResults(this.roundId()),
      mine: this.predictionsApi.getMine(this.roundId()),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ results, mine }) => {
          this.results.set(results);
          this.mine.set(mine);
          this.loading.set(false);
          this.loadBasePoints();
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }

  prediction(matchId: string): string {
    const p = this.mine()?.predictions.find((x) => x.roundMatchId === matchId);
    return p ? `${p.predictedHomeScore} × ${p.predictedAwayScore}` : '—';
  }

  score(matchId: string): MatchScore | null {
    return this.me()?.matchScores.find((x) => x.roundMatchId === matchId) ?? null;
  }

  /** The score of a match that earned points; a miss (no row, or a row worth 0) is null. */
  earned(matchId: string): MatchScore | null {
    const s = this.score(matchId);
    return s && s.finalPoints > 0 ? s : null;
  }

  categoryKey(category?: ScoreCategory): string {
    return category && category !== ScoreCategory.None ? 'category.' + category : '';
  }

  /** Best-effort: RoundResults carries neither the season nor the round number. */
  private loadBasePoints(): void {
    this.roundsApi
      .getById(this.roundId())
      .pipe(
        switchMap((round) => {
          this.roundNo.set(roundLabel(round.number, round.part));
          return this.scoringApi.get(round.seasonId);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ next: (cfg) => this.basePoints.set(cfg?.basePoints ?? null), error: () => {} });
  }
}
