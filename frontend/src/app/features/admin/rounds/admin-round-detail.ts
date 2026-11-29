import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { map } from 'rxjs';
import { RoundStatus } from '@core/models/enums';
import { ErrorState } from '@shared/components/error-state/error-state';
import { Icon } from '@shared/components/icon/icon';
import { PageHeader } from '@shared/components/page-header/page-header';
import { RoundStatusBadge } from '@shared/components/round-status-badge/round-status-badge';
import { Skeleton } from '@shared/components/skeleton/skeleton';
import { RoundLabelPipe } from '@shared/pipes/round-label.pipe';
import { AdminRoundMatchesTab } from './admin-round-matches-tab';
import { AdminRoundMessages } from './admin-round-messages';
import { AdminRoundPredictionsTab } from './admin-round-predictions-tab';
import { AdminRoundSummary } from './admin-round-summary';
import { RoundDetailStore } from './round-detail.store';
import { ROUND_TABS, ROUND_TAB_LABELS, parseRoundTab, roundTabParam } from './round-detail.util';

/**
 * The admin round page: header, the "…" menu with the rare actions, and four tabs on the same
 * route picked by `?tab=`. State and actions live in `RoundDetailStore`, shared with the tabs.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin-round-detail',
  imports: [
    RouterLink,
    TranslatePipe,
    ErrorState,
    Icon,
    PageHeader,
    RoundStatusBadge,
    Skeleton,
    RoundLabelPipe,
    AdminRoundSummary,
    AdminRoundMatchesTab,
    AdminRoundPredictionsTab,
    AdminRoundMessages,
  ],
  providers: [RoundDetailStore],
  templateUrl: './admin-round-detail.html',
  styles: `
    .round-menu {
      width: max-content;
      max-width: min(22rem, calc(100vw - 2rem));
    }
    .round-menu .dropdown-item {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
      white-space: normal;
    }
  `,
})
export class AdminRoundDetail implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(RoundDetailStore);

  protected readonly RoundStatus = RoundStatus;
  protected readonly tabs = ROUND_TABS;
  protected readonly tabLabels = ROUND_TAB_LABELS;
  protected readonly tabParam = roundTabParam;

  /** The open tab follows `?tab=`; switching it never touches the route params below. */
  protected readonly tab = toSignal(
    this.route.queryParamMap.pipe(map((p) => parseRoundTab(p.get('tab')))),
    { initialValue: parseRoundTab(this.route.snapshot.queryParamMap.get('tab')) },
  );

  ngOnInit(): void {
    // Parts link to each other on this same route, so follow the id instead of reading it once.
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.store.open(params.get('id') ?? '');
    });
  }
}
