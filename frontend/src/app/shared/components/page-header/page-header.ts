import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * One ancestor in a page's breadcrumb trail. `label` is an i18n KEY (the header translates it, so
 * it follows a language switch); `suffix` is literal text appended after it for the dynamic part,
 * e.g. `{ label: 'dashboard.round', suffix: '14' }` → "Rodada 14".
 */
export interface Crumb {
  label: string;
  suffix?: string;
  link: string | readonly unknown[];
  queryParams?: Record<string, string>;
}

/**
 * Shared page header: an optional breadcrumb trail above an h1 title, with a slot on the right for
 * page-level actions (buttons, pills).
 *
 * Trail convention: ancestors only, every item a link, no item for the current page (the h1 says
 * it) and no "Admin" root. Root/area pages pass no crumbs and get no trail at all.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-page-header',
  imports: [RouterLink, TranslatePipe],
  template: `
    <div class="d-flex justify-content-between align-items-start gap-2 mb-3 flex-wrap">
      <div class="flex-grow-1" style="min-width: 0">
        @if (crumbs().length > 0) {
          <nav class="page-trail" [attr.aria-label]="'common.breadcrumb' | translate">
            @for (c of crumbs(); track $index; let last = $last) {
              <a [routerLink]="c.link" [queryParams]="c.queryParams"
                >{{ c.label | translate }}{{ c.suffix ? ' ' + c.suffix : '' }}</a
              >{{ last ? '' : ' · ' }}
            }
          </nav>
        }
        <h1 class="h4 fw-bold mb-0">{{ title() }}</h1>
        @if (subtitle()) {
          <p class="text-muted small mb-0 mt-1">{{ subtitle() }}</p>
        }
      </div>
      <ng-content />
    </div>
  `,
})
export class PageHeader {
  readonly title = input.required<string>();
  readonly crumbs = input<readonly Crumb[]>([]);
  readonly subtitle = input<string>('');
}
