import { Component, ChangeDetectionStrategy, computed, input } from '@angular/core';
import { Competition } from '@core/models/enums';
import { competitionLabel } from '@shared/utils/match.util';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-competition-badge',
  imports: [],
  template: `<span class="badge badge-soft">{{ label() }}</span>`,
})
export class CompetitionBadge {
  readonly competition = input.required<Competition>();

  readonly label = computed(() => competitionLabel(this.competition()));
}
