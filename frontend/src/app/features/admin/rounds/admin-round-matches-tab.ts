import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { RoundStatus } from '@core/models/enums';
import { Icon } from '@shared/components/icon/icon';
import { MatchList } from '@shared/components/match-list/match-list';
import { MatchdaySummary } from '@shared/components/matchday-summary/matchday-summary';
import { RoundResultsEditor } from '@shared/components/round-results-editor/round-results-editor';
import { RoundDetailStore } from './round-detail.store';

/**
 * "Jogos" tab of the admin round page: the results editor once the round is locked, the way into
 * the match management, the results refresh with its summary, and the match list.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin-round-matches-tab',
  imports: [RouterLink, TranslatePipe, Icon, MatchList, MatchdaySummary, RoundResultsEditor],
  templateUrl: './admin-round-matches-tab.html',
  styles: `
    /* A row that is a button: drop the native chrome, keep the list-row hairline between rows. */
    .row-button {
      width: 100%;
      border-right: 0;
      border-bottom: 0;
      border-left: 0;
      background: transparent;
      font: inherit;
      text-align: left;
    }
    .tools-card > summary {
      cursor: pointer;
      list-style: none;
      color: var(--ink);
    }
    .tools-card > summary::-webkit-details-marker {
      display: none;
    }
    .tools-card > summary::after {
      content: '';
      width: 0.5rem;
      height: 0.5rem;
      margin-left: auto;
      border-right: 2px solid var(--muted);
      border-bottom: 2px solid var(--muted);
      transform: rotate(-45deg);
      transition: transform 0.15s ease;
    }
    .tools-card[open] > summary::after {
      transform: rotate(45deg);
    }
  `,
})
export class AdminRoundMatchesTab {
  protected readonly store = inject(RoundDetailStore);
  protected readonly RoundStatus = RoundStatus;
}
