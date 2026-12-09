import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { RoundMatch, ScoringConfig } from '@core/models';
import { computeMultiplier, isClassic } from '@shared/utils/match.util';
import { CompetitionBadge } from '../competition-badge/competition-badge';
import { Icon } from '../icon/icon';
import { MatchStatusBadge } from '../match-status-badge/match-status-badge';
import { MultiplierBadge } from '../multiplier-badge/multiplier-badge';
import { LocalDatePipe } from '@shared/pipes/local-date.pipe';

/**
 * Presentational list of a round's matches: competition, competition-round and multiplier
 * badges, classic and League One markers, kickoff time, the teams, and the score once the
 * match is under way. When `editable` is set it shows edit/remove actions and emits the
 * corresponding match; `matchdayEditable` alone offers just the competition-round edit, which
 * a closed round still allows.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-match-list',
  imports: [
    LocalDatePipe,
    TranslatePipe,
    CompetitionBadge,
    Icon,
    MatchStatusBadge,
    MultiplierBadge,
  ],
  template: `
    <div class="vstack gap-2">
      @for (m of matches(); track m.id) {
        <div class="card">
          <div class="card-body py-2 px-3">
            <div class="d-flex flex-wrap gap-2 align-items-center mb-1">
              <app-competition-badge
                [competition]="m.competition"
                [matchday]="m.competitionMatchday"
              />
              <app-match-status-badge [status]="m.status" />
              <app-multiplier-badge [multiplier]="multiplier(m)" />
              @if (classic(m)) {
                <span class="badge badge-accent">{{ 'predictions.classic' | translate }}</span>
              }
              <small class="text-muted ms-auto">{{ m.startsAt | localDate: 'dd/MM HH:mm' }}</small>
            </div>
            <div class="d-flex justify-content-between align-items-center gap-2">
              <span class="fw-semibold"
                >{{ m.homeTeamName }} <span class="text-muted">×</span> {{ m.awayTeamName }}</span
              >
              @if (hasScore(m)) {
                <span class="badge score-chip" style="flex: none"
                  >{{ m.homeScore }} - {{ m.awayScore }}</span
                >
              }
              @if (editable()) {
                <span class="d-flex gap-1" style="flex: none">
                  <button class="btn btn-sm btn-outline-secondary" (click)="edit.emit(m)">
                    <app-icon name="pencil" [size]="14" /> {{ 'common.edit' | translate }}
                  </button>
                  <button class="btn btn-sm btn-outline-danger" (click)="remove.emit(m)">
                    <app-icon name="trash-2" [size]="14" /> {{ 'common.remove' | translate }}
                  </button>
                </span>
              } @else if (matchdayEditable()) {
                <button
                  class="btn btn-sm btn-outline-secondary"
                  style="flex: none"
                  (click)="editMatchday.emit(m)"
                >
                  <app-icon name="pencil" [size]="14" />
                  {{ 'adminMatches.setMatchday' | translate }}
                </button>
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
})
export class MatchList {
  readonly matches = input<RoundMatch[]>([]);
  readonly editable = input(false);
  /** Offers only the competition-round edit (for a round whose matches are otherwise closed). */
  readonly matchdayEditable = input(false);
  /** Optional season ruleset so badges reflect a custom config (defaults when absent). */
  readonly config = input<ScoringConfig | null>(null);
  readonly edit = output<RoundMatch>();
  readonly remove = output<RoundMatch>();
  readonly editMatchday = output<RoundMatch>();

  protected readonly multiplier = (m: RoundMatch) => computeMultiplier(m, this.config());
  protected readonly classic = (m: RoundMatch) => isClassic(m, this.config());
  protected readonly hasScore = (m: RoundMatch) =>
    typeof m.homeScore === 'number' && typeof m.awayScore === 'number';
}
