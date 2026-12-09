import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Competition } from '@core/models/enums';
import {
  MatchdayCarrier,
  competitionLabel,
  competitionMatchdays,
  matchdayKey,
} from '@shared/utils/match.util';

/**
 * One muted line naming the competition rounds a set of matches comes from — "Rodadas da
 * competição: Premier League 15 · Championship 21 · FA Cup 3ª fase". Renders nothing when no
 * match has a known round. Worded in the template, so a language switch re-renders it.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-matchday-summary',
  imports: [TranslatePipe],
  template: `
    @if (groups().length > 0) {
      <span class="small text-muted"
        >{{ 'matchday.summary' | translate }}:
        @for (g of groups(); track g.competition; let last = $last) {
          {{ label(g.competition) }}
          @if (g.competition === cup) {
            @for (n of g.matchdays; track n; let lastN = $last) {
              {{ matchdayKey(g.competition) | translate: { n } }}{{ lastN ? '' : ',' }}
            }
          } @else {
            {{ g.matchdays.join(', ') }}
          }
          @if (!last) {
            ·
          }
        }
      </span>
    }
  `,
})
export class MatchdaySummary {
  readonly matches = input<readonly MatchdayCarrier[]>([]);

  protected readonly groups = computed(() => competitionMatchdays(this.matches()));
  protected readonly label = competitionLabel;
  protected readonly matchdayKey = matchdayKey;
  protected readonly cup = Competition.FACup;
}
