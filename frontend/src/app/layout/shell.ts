import { BrandMark } from '@shared/components/brand-mark/brand-mark';
import { Location } from '@angular/common';
import { Component, ChangeDetectionStrategy, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { filter } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { injectCurrentPath, pathOf } from '@core/navigation/current-path';
import { Lang, LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import { LoadingService } from '@core/notifications/loading.service';
import { GroupContextService } from '@core/services/group-context.service';
import { Icon } from '@shared/components/icon/icon';
import { APP_BUILD_TIME, APP_COMMIT, APP_VERSION } from '@version';
import { initials as initialsOf } from '@shared/utils/avatar.util';
import { isRootPath, parentPath } from './shell.util';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslatePipe, Icon, BrandMark],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly group = inject(GroupContextService);
  protected readonly loading = inject(LoadingService);
  protected readonly language = inject(LanguageService);
  protected readonly theme = inject(ThemeService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  /** Build version shown at the foot of the account menu; build time goes in the tooltip. */
  protected readonly version = APP_VERSION;
  protected readonly commit = APP_COMMIT && APP_COMMIT !== 'unknown' ? APP_COMMIT : '';
  protected readonly buildInfo = [APP_COMMIT, APP_BUILD_TIME].filter(Boolean).join(' · ');

  private readonly path = injectCurrentPath();
  /**
   * How many in-app page changes happened — tells us if history.back() is safe. Counts
   * path changes only: a navigation that just rewrites the query string with replaceUrl
   * (tabs, the OCR batch) adds no history entry, and counting it would let "back" leave
   * the app.
   */
  private pageChanges = 0;
  private lastPath = '';

  constructor() {
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((e) => {
        const path = pathOf(e.urlAfterRedirects);
        if (path !== this.lastPath) {
          this.lastPath = path;
          this.pageChanges++;
        }
      });
  }

  /** Phones get a back arrow in the bar on every page that isn't reached from a menu. */
  protected readonly showBack = computed(() => !isRootPath(this.path()));

  back(): void {
    if (this.pageChanges > 1) {
      this.location.back();
    } else {
      // Deep-linked with no in-app history: go one level up.
      this.router.navigateByUrl(parentPath(this.path()));
    }
  }

  /** Up to two initials from the signed-in user's name, for the avatar chip. */
  protected readonly initials = computed(() => {
    const name = this.auth.currentUser()?.name?.trim() ?? '';
    return name ? initialsOf(name) : '?';
  });

  logout(): void {
    this.group.clear();
    this.auth.logout();
    this.router.navigate(['/login']);
  }

  /** Drops the current group context and returns to the group chooser. */
  switchGroup(): void {
    this.group.clear();
    this.router.navigate(['/select-group']);
  }

  setLanguage(lang: Lang): void {
    this.language.use(lang);
  }
}
