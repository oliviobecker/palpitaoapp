import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { RoundStatus } from '@core/models/enums';
import { Icon } from '@shared/components/icon/icon';
import { AdminFlavioOverrides } from './admin-flavio-overrides';
import { RoundDetailStore } from './round-detail.store';

/**
 * "Palpites" tab of the admin round page: who is missing predictions (with the absence
 * override), the ways to enter or inspect them, and the Flávio Rule exemptions.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin-round-predictions-tab',
  imports: [RouterLink, TranslatePipe, Icon, AdminFlavioOverrides],
  templateUrl: './admin-round-predictions-tab.html',
})
export class AdminRoundPredictionsTab {
  protected readonly store = inject(RoundDetailStore);
  protected readonly RoundStatus = RoundStatus;

  /** Ways to enter or inspect the round's predictions, each on its own page. */
  protected readonly links = [
    { icon: 'pencil', label: 'roundDetail.registerPredictions', path: 'manual-predictions' },
    { icon: 'image', label: 'roundDetail.importImage', path: 'import-predictions' },
    { icon: 'eye', label: 'roundDetail.importHistory', path: 'import-history' },
    { icon: 'search', label: 'scout.title', path: 'scout' },
  ] as const;
}
