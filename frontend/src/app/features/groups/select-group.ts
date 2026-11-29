import { BrandMark } from '@shared/components/brand-mark/brand-mark';
import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '@core/auth/auth.service';
import { GroupRole } from '@core/models/enums';
import { MyGroup } from '@core/models';
import { GroupContextService } from '@core/services/group-context.service';
import { GroupsService } from '@core/services/groups.service';
import { ErrorState } from '@shared/components/error-state/error-state';
import { Icon } from '@shared/components/icon/icon';
import { SkeletonList } from '@shared/components/skeleton/skeleton-list';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-select-group',
  imports: [TranslatePipe, BrandMark, ErrorState, Icon, SkeletonList],
  template: `
    <div class="container py-4" style="max-width: 560px;">
      <div class="text-center mb-4">
        <div class="auth-logo"><app-brand-mark [size]="48" /></div>
        <h1 class="h4 fw-bold mb-1">{{ 'selectGroup.title' | translate }}</h1>
        <p class="text-muted small mb-0">{{ 'selectGroup.subtitle' | translate }}</p>
      </div>

      @if (auth.isAdmin()) {
        <div class="alert alert-warning py-2 small" role="alert">
          {{ 'superAdmin.selectGroupHint' | translate }}
        </div>
      }

      @if (loading()) {
        <app-skeleton-list [count]="2" />
      } @else if (error()) {
        <app-error-state (retry)="load()" />
      } @else if (groups().length === 0) {
        <div class="alert alert-warning" role="alert">
          {{ 'group.noApprovedAccess' | translate }}
        </div>
      } @else {
        <div class="list-card">
          @for (g of groups(); track g.groupId) {
            <button type="button" class="list-row group-row" (click)="enter(g)">
              <span class="flex-grow-1 fw-semibold text-truncate">{{ g.groupName }}</span>
              <span class="badge text-bg-secondary">{{ 'groupRole.' + g.role | translate }}</span>
              <app-icon name="chevron-right" [size]="16" class="text-muted" />
            </button>
          }
        </div>
      }

      <div class="text-center mt-4">
        <button type="button" class="btn btn-link btn-sm text-muted" (click)="logout()">
          {{ 'nav.logout' | translate }}
        </button>
      </div>
    </div>
  `,
  // A row that is a button: drop the native chrome, keep the list-row hairline between rows.
  styles: `
    .group-row {
      width: 100%;
      border-right: 0;
      border-bottom: 0;
      border-left: 0;
      background: transparent;
      font: inherit;
      text-align: left;
    }
    .group-row:first-child {
      border-top: 0;
    }
  `,
})
export class SelectGroup implements OnInit {
  private readonly groupsApi = inject(GroupsService);
  private readonly groupContext = inject(GroupContextService);
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  /** The request failed: not the same as having no group. */
  protected readonly error = signal(false);
  protected readonly groups = signal<MyGroup[]>([]);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.groupsApi
      .myGroups()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (groups) => {
          this.groups.set(groups);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      });
  }

  enter(group: MyGroup): void {
    this.groupContext.select(group);
    this.router.navigate([group.role === GroupRole.GroupAdmin ? '/admin' : '/dashboard']);
  }

  logout(): void {
    this.groupContext.clear();
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
