import { AdminUsersService } from '@core/services/admin/admin-users.service';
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
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { forkJoin } from 'rxjs';
import { RoundStatus } from '@core/models/enums';
import { Participant, RoundSummary, Season } from '@core/models';
import { RoundsService } from '@core/services/rounds.service';
import { SeasonsService } from '@core/services/seasons.service';
import { ErrorState } from '@shared/components/error-state/error-state';
import { Icon } from '@shared/components/icon/icon';
import { PageHeader } from '@shared/components/page-header/page-header';
import { SkeletonList } from '@shared/components/skeleton/skeleton-list';
import { RoundLabelPipe } from '@shared/pipes/round-label.pipe';
import { compareRounds } from '@shared/utils/round-name.util';
import { PendingRequestsStore } from '../shared/pending-requests.store';

/** One thing on the admin's plate, most urgent first. */
export interface AdminTodo {
  icon: string;
  tile: string;
  /** i18n key; `round` / `count` fill its placeholders. */
  text: string;
  link: string;
  /** Lands the link on a tab of the round page. */
  queryParams?: Record<string, string>;
  round?: RoundSummary;
  count?: number;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin',
  imports: [RouterLink, TranslatePipe, ErrorState, PageHeader, Icon, SkeletonList, RoundLabelPipe],
  styles: `
    .todo-list .action-card {
      padding-block: 0.75rem;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
      gap: 1rem;
    }
    .summary-grid__value {
      font-size: var(--fs-xl);
      font-weight: 700;
      line-height: 1.1;
      font-variant-numeric: tabular-nums;
    }
  `,
  templateUrl: './admin.html',
})
export class Admin implements OnInit {
  private readonly seasonsApi = inject(SeasonsService);
  private readonly roundsApi = inject(RoundsService);
  private readonly pending = inject(PendingRequestsStore);
  private readonly usersApi = inject(AdminUsersService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly activeSeason = signal<Season | null>(null);
  protected readonly rounds = signal<RoundSummary[]>([]);
  protected readonly participants = signal<Participant[]>([]);
  protected readonly pendingRequests = this.pending.count;

  /**
   * "Needs you": what is waiting on the admin, most urgent first — requests to approve,
   * rounds waiting for a result, rounds open for predictions, drafts to publish. With no
   * active season the only thing to do is create one.
   */
  protected readonly todos = computed<AdminTodo[]>(() => {
    if (!this.activeSeason()) {
      return [
        {
          icon: 'calendar-days',
          tile: 'icon-tile--green',
          text: 'adminDash.todoNoSeason',
          link: '/admin/seasons',
        },
      ];
    }
    const rounds = [...this.rounds()].sort(compareRounds);
    const byStatus = (status: RoundStatus) => rounds.filter((r) => r.status === status);
    const todos: AdminTodo[] = [];
    if (this.pendingRequests() > 0) {
      todos.push({
        icon: 'clipboard-list',
        tile: 'icon-tile--amber',
        text:
          this.pendingRequests() === 1 ? 'adminDash.todoRequestOne' : 'adminDash.todoRequestMany',
        link: '/admin/registration-requests',
        count: this.pendingRequests(),
      });
    }
    for (const round of byStatus(RoundStatus.Locked)) {
      todos.push({
        icon: 'hourglass',
        tile: 'icon-tile--amber',
        text: 'adminDash.todoLocked',
        link: `/admin/rounds/${round.id}`,
        // Results are what a locked round waits for: open it on the tab that takes them.
        queryParams: { tab: 'matches' },
        round,
      });
    }
    for (const round of byStatus(RoundStatus.Published)) {
      todos.push({
        icon: 'play',
        tile: 'icon-tile--green',
        text: 'adminDash.todoOpen',
        link: `/admin/rounds/${round.id}`,
        round,
      });
    }
    for (const round of byStatus(RoundStatus.Draft)) {
      todos.push({
        icon: 'file-pen',
        tile: '',
        text: 'adminDash.todoDraft',
        link: `/admin/rounds/${round.id}`,
        round,
      });
    }
    return todos;
  });
  protected readonly counts = computed(() => ({
    draft: this.rounds().filter((r) => r.status === RoundStatus.Draft).length,
    published: this.rounds().filter((r) => r.status === RoundStatus.Published).length,
    awaiting: this.rounds().filter((r) => r.status === RoundStatus.Locked).length,
    scored: this.rounds().filter((r) => r.status === RoundStatus.Scored).length,
  }));
  protected readonly activeParticipants = computed(
    () => this.participants().filter((p) => p.isActive && !p.isEliminated).length,
  );
  protected readonly eliminatedParticipants = computed(
    () => this.participants().filter((p) => p.isEliminated).length,
  );

  /** The season at a glance: one row of numbers under the to-do list. */
  protected readonly summary = computed(() => {
    const c = this.counts();
    return [
      { value: c.draft, label: 'adminDash.drafts' },
      { value: c.published, label: 'adminDash.published' },
      { value: c.awaiting, label: 'adminDash.awaiting' },
      { value: c.scored, label: 'adminDash.scored' },
      { value: this.activeParticipants(), label: 'adminDash.activeParticipants' },
      { value: this.eliminatedParticipants(), label: 'adminDash.eliminated' },
    ];
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    forkJoin({
      season: this.seasonsApi.getActive(),
      rounds: this.roundsApi.getAll(),
      participants: this.usersApi.listParticipants(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ season, rounds, participants }) => {
          this.activeSeason.set(season);
          this.rounds.set(rounds);
          this.participants.set(Array.isArray(participants) ? participants : []);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }
}
