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
import { TranslatePipe } from '@ngx-translate/core';
import { of, switchMap } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { Standing } from '@core/models';
import { SeasonsService } from '@core/services/seasons.service';
import { StandingsService } from '@core/services/standings.service';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { ErrorState } from '@shared/components/error-state/error-state';
import { PageHeader } from '@shared/components/page-header/page-header';
import { SkeletonList } from '@shared/components/skeleton/skeleton-list';
import { avatarColor, initials } from '@shared/utils/avatar.util';
import { Podium } from '@shared/components/podium/podium';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-standings',
  imports: [
    NgTemplateOutlet,
    Podium,
    RouterLink,
    TranslatePipe,
    EmptyState,
    ErrorState,
    PageHeader,
    SkeletonList,
  ],
  templateUrl: './standings.html',
  styles: `
    .flex-none {
      flex: none;
    }
    /* The table sits flush in the bordered surface: no second line under the last row. */
    .standings-table > :not(caption) > * > * {
      padding-inline: 1rem;
    }
    .standings-table > tbody > tr:last-child > * {
      border-bottom-width: 0;
    }
  `,
})
export class Standings implements OnInit {
  private readonly seasonsApi = inject(SeasonsService);
  private readonly standingsApi = inject(StandingsService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly standings = signal<Standing[]>([]);
  protected readonly myId = computed(() => this.auth.currentUser()?.id);

  protected readonly initials = initials;
  protected readonly avatarColor = avatarColor;

  /** Top three for the podium; only shown when there are at least three players. */
  protected readonly podium = computed(() => this.standings().slice(0, 3));

  /** Name filter (shown from 11 players on). */
  protected readonly query = signal('');

  /**
   * The list under the podium: it starts at 4th when the podium shows the top three, so
   * nobody is listed twice. A search lists every match, podium places included.
   */
  protected readonly rows = computed(() => {
    const all = this.standings();
    const q = this.query().trim().toLocaleLowerCase();
    if (q) return all.filter((s) => s.name.toLocaleLowerCase().includes(q));
    return all.length >= 3 ? all.slice(3) : all;
  });

  /** Points behind the leader; 0 (falsy) for the leader and anyone level with them. */
  protected gap(s: Standing): number {
    const leader = this.standings()[0]?.totalPoints ?? 0;
    return Math.max(0, leader - s.totalPoints);
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    // Standings belong to the group's active season (certame). Deriving the
    // season from rounds[0] picked the wrong certame whenever a group had more
    // than one, leaving the table empty for the certame actually being scored.
    this.loading.set(true);
    this.error.set(false);
    this.seasonsApi
      .getActive()
      .pipe(
        switchMap((season) => (season ? this.standingsApi.getStandings(season.id) : of(null))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (rows) => {
          if (rows) {
            this.standings.set(rows);
          }
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }
}
