import { Component, ChangeDetectionStrategy, OnInit, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { injectCurrentPath } from '@core/navigation/current-path';
import { PendingRequestsStore } from '../shared/pending-requests.store';
import { AdminArea, adminAreaOf } from './admin-nav.util';

interface AdminTab {
  area: AdminArea;
  label: string;
  link: string;
  /** When true, shows the pending-requests count. */
  badge?: boolean;
}

/**
 * Layout wrapper for every `/admin/**` page: the four-area menu (Panel · Rounds ·
 * Participants · Settings) and, under Participants, the second-level strip for the list,
 * the registration requests and the OCR aliases. The active area comes from the URL
 * (see `adminAreaOf`), because one area covers several route prefixes.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslatePipe],
  providers: [PendingRequestsStore],
  template: `
    <nav class="tab-strip mb-3" [attr.aria-label]="'nav.admin' | translate">
      @for (t of tabs; track t.area) {
        <a
          class="tab-strip__tab"
          [routerLink]="t.link"
          [class.is-active]="area() === t.area"
          [attr.aria-current]="area() === t.area ? 'page' : null"
        >
          {{ t.label | translate }}
          @if (t.badge && pending.count() > 0) {
            <span class="badge text-bg-danger badge-solid">{{ pending.count() }}</span>
          }
        </a>
      }
    </nav>

    @if (area() === 'participants') {
      <nav
        class="tab-strip tab-strip--sub mb-3"
        [attr.aria-label]="'adminNav.participants' | translate"
      >
        <a class="tab-strip__tab" routerLink="/admin/participants" routerLinkActive="is-active">{{
          'adminNav.list' | translate
        }}</a>
        <a
          class="tab-strip__tab"
          routerLink="/admin/registration-requests"
          routerLinkActive="is-active"
        >
          {{ 'adminNav.requests' | translate }}
          @if (pending.count() > 0) {
            <span class="tab-strip__count">{{ pending.count() }}</span>
          }
        </a>
        <a class="tab-strip__tab" routerLink="/admin/ocr-aliases" routerLinkActive="is-active">{{
          'adminNav.aliases' | translate
        }}</a>
      </nav>
    }

    <router-outlet />
  `,
})
export class AdminLayout implements OnInit {
  protected readonly pending = inject(PendingRequestsStore);
  private readonly path = injectCurrentPath();

  protected readonly area = computed(() => adminAreaOf(this.path()));

  protected readonly tabs: AdminTab[] = [
    { area: 'panel', label: 'adminNav.panel', link: '/admin' },
    { area: 'rounds', label: 'adminNav.rounds', link: '/admin/rounds' },
    {
      area: 'participants',
      label: 'adminNav.participants',
      link: '/admin/participants',
      badge: true,
    },
    { area: 'settings', label: 'adminNav.settings', link: '/admin/settings' },
  ];

  ngOnInit(): void {
    this.pending.refresh();
  }
}
