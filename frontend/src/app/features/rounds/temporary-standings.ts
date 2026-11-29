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
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AuthService } from '@core/auth/auth.service';
import { TemporaryStanding, TemporaryStandings } from '@core/models';
import { ToastService } from '@core/notifications/toast.service';
import { GroupContextService } from '@core/services/group-context.service';
import { RoundsService } from '@core/services/rounds.service';
import { EmptyState } from '@shared/components/empty-state/empty-state';
import { ErrorState } from '@shared/components/error-state/error-state';
import { Icon } from '@shared/components/icon/icon';
import { Loading } from '@shared/components/loading/loading';
import { copyToClipboard } from '@shared/utils/clipboard.util';
import { positionMovement } from '@shared/utils/position-movement.util';
import { buildTemporaryStandingsMessage } from '@shared/utils/temporary-standings-message.util';
import { LocalDatePipe } from '@shared/pipes/local-date.pipe';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-temporary-standings',
  imports: [RouterLink, TranslatePipe, LocalDatePipe, EmptyState, ErrorState, Icon, Loading],
  template: `
    <div class="mb-3">
      <div class="page-trail">
        <a routerLink="/rounds">{{ 'nav.rounds' | translate }}</a> ·
        {{ 'temporaryStandings.title' | translate }}
      </div>
      <h1 class="h4 fw-bold mb-0">{{ 'temporaryStandings.title' | translate }}</h1>
    </div>

    @if (loading()) {
      <app-loading />
    } @else if (error()) {
      <app-error-state (retry)="load()" />
    } @else if (data(); as d) {
      <div class="alert alert-warning py-2">
        <app-icon name="timer" [size]="15" /> {{ 'temporaryStandings.notice' | translate }}
      </div>

      <div class="d-flex flex-wrap gap-3 small text-muted mb-3">
        <span>{{ 'temporaryStandings.computed' | translate }}: {{ d.computedMatches }}</span>
        <span>{{ 'temporaryStandings.remaining' | translate }}: {{ d.remainingMatches }}</span>
        @if (d.lastUpdatedAt) {
          <span
            >{{ 'temporaryStandings.lastUpdated' | translate }}:
            {{ d.lastUpdatedAt | localDate: 'dd/MM HH:mm' }}</span
          >
        }
      </div>

      @if (d.standings.length === 0) {
        <app-empty-state [message]="'temporaryStandings.empty' | translate" />
      } @else {
        <div class="vstack gap-2">
          @for (s of d.standings; track s.userId) {
            <div class="card" [class.border-primary]="isMe(s.userId)">
              <div class="card-body py-2 px-3">
                <div class="d-flex align-items-center gap-2">
                  <span class="fw-bold fs-5" style="min-width: 1.6rem">{{ s.position }}</span>
                  <div class="flex-grow-1">
                    <div class="fw-semibold">
                      {{ s.name }}
                      @if (isMe(s.userId)) {
                        <span class="badge text-bg-primary ms-1">{{
                          'common.you' | translate
                        }}</span>
                      }
                      @if (s.willBeAbsent) {
                        <span class="badge text-bg-secondary ms-1">{{
                          'temporaryStandings.absent' | translate
                        }}</span>
                      }
                    </div>
                    <div class="small text-muted">
                      {{ 'temporaryStandings.official' | translate }}:
                      {{ s.currentOfficialTotalPoints }} · +{{ s.roundTemporaryPoints }}
                      {{ 'temporaryStandings.roundPoints' | translate }}
                    </div>
                  </div>
                  @if (movement(s); as m) {
                    <span class="small fw-semibold text-nowrap" [class]="m.css">
                      <app-icon [name]="m.icon" [size]="14" /><span aria-hidden="true">{{
                        m.places
                      }}</span>
                      <span class="visually-hidden">{{
                        m.label | translate: { n: m.places }
                      }}</span>
                    </span>
                  }
                  <div class="text-end">
                    <div class="fw-bold fs-5 text-primary">{{ s.projectedTotalPoints }}</div>
                    <div class="small text-muted">
                      {{ 'temporaryStandings.projectedTotal' | translate }}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          }
        </div>

        <!-- Copy-ready text for the group. Below the standings: they are what the page is for. -->
        <div class="card mt-3">
          <div class="card-body">
            <div class="d-flex justify-content-between align-items-center mb-2">
              <h2 class="h6 fw-bold mb-0">{{ 'temporaryStandings.groupMessage' | translate }}</h2>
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
      }
    }
  `,
})
export class TemporaryStandingsView implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly roundsApi = inject(RoundsService);
  private readonly auth = inject(AuthService);
  private readonly group = inject(GroupContextService);
  private readonly toast = inject(ToastService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly data = signal<TemporaryStandings | null>(null);
  private readonly myId = computed(() => this.auth.currentUser()?.id ?? null);
  protected readonly message = computed(() => {
    const d = this.data();
    return d && d.standings.length > 0
      ? buildTemporaryStandingsMessage(d, this.group.groupName() ?? '')
      : '';
  });
  private roundId = '';

  ngOnInit(): void {
    this.roundId = this.route.snapshot.paramMap.get('id') ?? '';
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.roundsApi
      .getTemporaryStandings(this.roundId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => {
          this.data.set(d);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }

  isMe(userId: string): boolean {
    return this.myId() === userId;
  }

  /** The ▲/▼ badge for a row, or null when the round leaves them where they are. */
  movement(s: TemporaryStanding): {
    places: number;
    icon: string;
    css: string;
    label: string;
  } | null {
    const n = positionMovement(s);
    if (n === 0) return null;
    return n > 0
      ? { places: n, icon: 'arrow-up', css: 'text-success', label: 'temporaryStandings.movedUp' }
      : {
          places: -n,
          icon: 'arrow-down',
          css: 'text-danger',
          label: 'temporaryStandings.movedDown',
        };
  }

  async copy(): Promise<void> {
    const ok = await copyToClipboard(this.message());
    this.toast.success(
      this.translate.instant(ok ? 'roundDetail.copied' : 'roundDetail.copyFailed'),
    );
  }
}
