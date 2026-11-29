import { AdminScoutService } from '@core/services/admin/admin-scout.service';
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
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { RoundScout } from '@core/models';
import { ToastService } from '@core/notifications/toast.service';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { Icon } from '@shared/components/icon/icon';
import { Loading } from '@shared/components/loading/loading';
import { PageHeader } from '@shared/components/page-header/page-header';
import { copyToClipboard } from '@shared/utils/clipboard.util';
import { buildMatchScoutMessage } from '@shared/utils/scout-message.util';
import { LocalDatePipe } from '@shared/pipes/local-date.pipe';
import { adminRoundCrumbs } from '../shared/admin-crumbs.util';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin-round-scout',
  imports: [FormsModule, LocalDatePipe, TranslatePipe, EmptyState, Icon, Loading, PageHeader],
  template: `
    <app-page-header [title]="'scout.title' | translate" [crumbs]="crumbs()" />

    @if (loading()) {
      <app-loading />
    } @else if (scout(); as s) {
      <p class="text-muted small">{{ 'scout.hint' | translate }}</p>

      @if (matches().length > 0) {
        <div class="mb-3">
          <label for="scout-match" class="form-label">{{ 'scout.match' | translate }}</label>
          <div class="input-group input-group-lg">
            <span class="input-group-text"><app-icon name="goal" [size]="16" /></span>
            <select id="scout-match" class="form-select" [(ngModel)]="selectedMatchId">
              @for (m of matches(); track m.roundMatchId) {
                <option [value]="m.roundMatchId">
                  {{ m.startsAt | localDate: 'dd/MM HH:mm' }} · {{ m.homeTeamName }} ×
                  {{ m.awayTeamName }}
                </option>
              }
            </select>
          </div>
        </div>

        <div class="card mb-3">
          <div class="card-body">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <h2 class="h6 fw-bold mb-0">{{ 'scout.groupMessage' | translate }}</h2>
              <button class="btn btn-sm btn-primary" type="button" (click)="copy()">
                <app-icon name="copy" [size]="14" /> {{ 'roundDetail.copy' | translate }}
              </button>
            </div>
            <pre
              class="small mb-0 p-2 copy-message rounded"
              style="white-space: pre-wrap; word-break: break-word"
              >{{ message() }}</pre
            >
          </div>
        </div>
      } @else {
        <app-empty-state [message]="'scout.empty' | translate" />
      }
    }
  `,
})
export class AdminRoundScout implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly scoutApi = inject(AdminScoutService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly roundId = signal('');
  protected readonly loading = signal(true);
  protected readonly scout = signal<RoundScout | null>(null);
  protected readonly crumbs = computed(() => {
    const s = this.scout();
    return adminRoundCrumbs(this.roundId(), s && { number: s.roundNumber, part: s.roundPart });
  });
  protected readonly selectedMatchId = signal('');

  protected readonly matches = computed(() => this.scout()?.matches ?? []);
  protected readonly selectedMatch = computed(() => {
    const all = this.matches();
    return all.find((m) => m.roundMatchId === this.selectedMatchId()) ?? all[0] ?? null;
  });
  protected readonly message = computed(() => {
    const m = this.selectedMatch();
    return m ? buildMatchScoutMessage(m) : '';
  });

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    this.roundId.set(id);
    this.scoutApi
      .getRoundScout(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (s) => {
          this.scout.set(s);
          this.selectedMatchId.set(s.matches[0]?.roundMatchId ?? '');
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  async copy(): Promise<void> {
    const ok = await copyToClipboard(this.message());
    this.toast.success(
      this.translate.instant(ok ? 'roundDetail.copied' : 'roundDetail.copyFailed'),
    );
  }
}
