import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, switchMap } from 'rxjs';

const BRAND_KEY = 'app.name';

/**
 * Browser tab title: a route's `title` is an i18n KEY, shown as "<page> · <brand>" (the brand is
 * Palpitão in pt-BR, FanPicks in en-US). A route without one shows the brand alone. The title
 * follows a language switch, not just a navigation.
 */
@Injectable({ providedIn: 'root' })
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly translate = inject(TranslateService);
  private readonly title = inject(Title);
  private readonly pageKey = new BehaviorSubject<string | undefined>(undefined);

  constructor() {
    super();
    this.pageKey
      .pipe(
        // `stream` re-emits on every language change; switchMap drops the previous route's stream.
        switchMap((key) => this.translate.stream(key ? [BRAND_KEY, key] : [BRAND_KEY])),
        takeUntilDestroyed(),
      )
      .subscribe((texts: Record<string, string>) => this.apply(texts));
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.pageKey.next(this.buildTitle(snapshot));
  }

  private apply(texts: Record<string, string>): void {
    const brand = texts[BRAND_KEY];
    // A missing translation comes back as its own key: the file has not loaded yet, so keep the
    // static title from index.html rather than showing a raw key.
    if (!brand || brand === BRAND_KEY) {
      return;
    }
    const key = this.pageKey.value;
    const page = key ? texts[key] : undefined;
    this.title.setTitle(page && page !== key ? `${page} · ${brand}` : brand);
  }
}
