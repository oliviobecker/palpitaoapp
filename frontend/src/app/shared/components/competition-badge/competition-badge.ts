import { Component, ChangeDetectionStrategy, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Competition } from '@core/models/enums';
import { competitionLabel, matchdayKey } from '@shared/utils/match.util';

/**
 * A competition as a neutral badge — "Premier League" — with, when given, the round of it the
 * match belongs to: "Premier League · Rodada 15".
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-competition-badge',
  imports: [TranslatePipe],
  template: `<span class="badge badge-soft"
    >{{ label() }}
    @if (matchday(); as n) {
      · {{ key() | translate: { n } }}
    }
  </span>`,
})
export class CompetitionBadge {
  readonly competition = input.required<Competition>();
  /** The competition's own round of the match; nothing extra is shown without it. */
  readonly matchday = input<number | null | undefined>(null);

  readonly label = computed(() => competitionLabel(this.competition()));
  protected readonly key = computed(() => matchdayKey(this.competition()));
}
