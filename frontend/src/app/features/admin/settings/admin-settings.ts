import { Component, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '@shared/components/icon/icon';
import { PageHeader } from '@shared/components/page-header/page-header';

/**
 * The "Settings" area of the admin menu: the season-level setup pages an admin opens
 * rarely (seasons, scoring rules, team catalogue, audit log), one tap away instead of
 * four permanent menu entries.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-admin-settings',
  imports: [RouterLink, TranslatePipe, Icon, PageHeader],
  template: `
    <app-page-header
      [title]="'adminSettings.title' | translate"
      [subtitle]="'adminSettings.subtitle' | translate"
    />

    <div class="list-card">
      @for (item of items; track item.link) {
        <a class="list-row" [routerLink]="item.link">
          <span class="icon-tile"><app-icon [name]="item.icon" [size]="20" /></span>
          <span class="flex-grow-1">
            <span class="d-block fw-semibold">{{ item.title | translate }}</span>
            <span class="d-block small text-muted">{{ item.sub | translate }}</span>
          </span>
          <app-icon name="chevron-right" [size]="20" class="text-muted" />
        </a>
      }
    </div>
  `,
})
export class AdminSettings {
  protected readonly items = [
    {
      icon: 'calendar-days',
      title: 'adminSettings.seasons',
      sub: 'adminSettings.seasonsSub',
      link: '/admin/seasons',
    },
    {
      icon: 'calculator',
      title: 'adminSettings.scoring',
      sub: 'adminSettings.scoringSub',
      link: '/admin/scoring',
    },
    {
      icon: 'shield',
      title: 'adminSettings.teams',
      sub: 'adminSettings.teamsSub',
      link: '/admin/teams',
    },
    {
      icon: 'scroll-text',
      title: 'adminSettings.audit',
      sub: 'adminSettings.auditSub',
      link: '/admin/audit',
    },
  ];
}
