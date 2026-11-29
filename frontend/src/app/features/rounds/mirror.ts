import { HttpErrorResponse } from '@angular/common/http';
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
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Mirror as MirrorView, MirrorParticipant } from '@core/models';
import { PredictionsService } from '@core/services/predictions.service';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { ErrorState } from '@shared/components/error-state/error-state';
import { Icon } from '@shared/components/icon/icon';
import { PageHeader } from '@shared/components/page-header/page-header';
import { SkeletonList } from '@shared/components/skeleton/skeleton-list';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-mirror',
  imports: [FormsModule, TranslatePipe, EmptyState, ErrorState, Icon, PageHeader, SkeletonList],
  templateUrl: './mirror.html',
  // A reading column on desktop instead of a full-width row per match.
  styles: ':host { display: block; max-width: 720px; margin-inline: auto; }',
})
export class Mirror implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly predictionsApi = inject(PredictionsService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  /** The request itself failed (network, 5xx, unknown round): retryable. */
  protected readonly error = signal(false);
  /** True when the API answered 422: the mirror is not released yet (before the lock). */
  protected readonly blocked = signal(false);
  /** True when the API refused access (403) — group has the feature disabled. */
  protected readonly forbidden = signal(false);
  protected readonly mirror = signal<MirrorView | null>(null);
  protected readonly participantFilter = signal('');
  protected readonly matchFilter = signal('');
  protected readonly hasFilters = computed(
    () => !!this.participantFilter() || !!this.matchFilter(),
  );

  protected readonly matchLabels = computed(() => {
    const map = new Map<string, string>();
    for (const m of this.mirror()?.matches ?? []) {
      map.set(m.roundMatchId, `${m.homeTeamName} × ${m.awayTeamName}`);
    }
    return map;
  });

  protected readonly participants = computed<MirrorParticipant[]>(() => {
    const all = this.mirror()?.participants ?? [];
    const filter = this.participantFilter();
    return filter ? all.filter((p) => p.userId === filter) : all;
  });

  private roundId = '';

  ngOnInit(): void {
    this.roundId = this.route.snapshot.paramMap.get('id') ?? '';
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.forbidden.set(false);
    this.blocked.set(false);
    this.predictionsApi
      .getMirror(this.roundId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (m) => {
          this.mirror.set(m);
          this.loading.set(false);
        },
        error: (err: HttpErrorResponse) => {
          // 403 = group disabled the feature for participants; 422 = the business rule
          // "mirror not released yet" (before the lock). Anything else (network, 5xx, 404)
          // is a real failure: say so and offer a retry instead of "available after lock".
          if (err.status === 403) {
            this.forbidden.set(true);
          } else if (err.status === 422) {
            this.blocked.set(true);
          } else {
            this.error.set(true);
          }
          this.loading.set(false);
        },
      });
  }

  clearFilters(): void {
    this.participantFilter.set('');
    this.matchFilter.set('');
  }

  matchLabel(roundMatchId: string): string {
    return this.matchLabels().get(roundMatchId) ?? '';
  }

  visiblePredictions(participant: MirrorParticipant) {
    const matchId = this.matchFilter();
    return matchId
      ? participant.predictions.filter((p) => p.roundMatchId === matchId)
      : participant.predictions;
  }
}
