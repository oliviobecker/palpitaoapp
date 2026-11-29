import { Component, ChangeDetectionStrategy, computed, input } from '@angular/core';
import { Competition } from '@core/models/enums';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-competition-badge',
  imports: [],
  template: `<span class="badge badge-soft">{{ label() }}</span>`,
})
export class CompetitionBadge {
  readonly competition = input.required<Competition>();

  readonly label = computed(() => {
    switch (this.competition()) {
      case Competition.PremierLeague:
        return 'Premier League';
      case Competition.FACup:
        return 'FA Cup';
      case Competition.Championship:
        return 'Championship';
      case Competition.LeagueOne:
        return 'League One';
      case Competition.FifaWorldCup:
        return 'FIFA World Cup';
      default:
        return this.competition();
    }
  });
}
