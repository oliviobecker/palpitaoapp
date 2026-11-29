import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { RoundStatus } from '@core/models/enums';
import { Icon } from '@shared/components/icon/icon';
import { RoundLabelPipe } from '@shared/pipes/round-label.pipe';
import { RoundDetailStore } from './round-detail.store';
import { RoundStepper } from './round-stepper';

/**
 * "Resumo" tab of the admin round page: where the round is in its lifecycle, the one action that
 * moves it forward (with the undo beside it), and its number and name.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin-round-summary',
  imports: [ReactiveFormsModule, RouterLink, TranslatePipe, Icon, RoundLabelPipe, RoundStepper],
  templateUrl: './admin-round-summary.html',
})
export class AdminRoundSummary {
  protected readonly store = inject(RoundDetailStore);
  protected readonly RoundStatus = RoundStatus;
}
