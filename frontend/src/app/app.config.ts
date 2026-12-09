import { registerLocaleData } from '@angular/common';
import localeEn from '@angular/common/locales/en';
import localePt from '@angular/common/locales/pt';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import { TitleStrategy, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { provideTranslateHttpLoader } from '@ngx-translate/http-loader';
import {
  provideLucideIcons,
  LucideArrowDown,
  LucideArrowLeft,
  LucideArrowLeftRight,
  LucideArrowRight,
  LucideArrowUp,
  LucideBan,
  LucideCalculator,
  LucideCalendarDays,
  LucideChartColumn,
  LucideCheck,
  LucideChevronDown,
  LucideChevronLeft,
  LucideChevronRight,
  LucideCircle,
  LucideCircleCheck,
  LucideClipboardList,
  LucideClock,
  LucideDownload,
  LucideEllipsis,
  LucideExternalLink,
  LucideEye,
  LucideEyeOff,
  LucideFilePen,
  LucideFlag,
  LucideHourglass,
  LucideHouse,
  LucideInbox,
  LucideLink,
  LucideList,
  LucideLock,
  LucideLockOpen,
  LucideLogOut,
  LucideMail,
  LucideMoon,
  LucidePencil,
  LucidePlane,
  LucidePlay,
  LucidePlus,
  LucideRefreshCw,
  LucideSave,
  LucideScrollText,
  LucideSearch,
  LucideSettings,
  LucideShield,
  LucideShuffle,
  LucideStar,
  LucideSun,
  LucideTag,
  LucideTarget,
  LucideTriangleAlert,
  LucideTrophy,
  LucideUnlink,
  LucideUser,
  LucideUsers,
  LucideX,
  LucideCopy,
  LucideGoal,
  LucideImage,
  LucideLanguages,
  LucideLightbulb,
  LucideReceipt,
  LucideTimer,
  LucideTrash2,
  LucideUndo2,
} from '@lucide/angular';
import { routes } from './app.routes';
import { authInterceptor } from '@core/interceptors/auth.interceptor';
import { errorInterceptor } from '@core/interceptors/error.interceptor';
import { groupInterceptor } from '@core/interceptors/group.interceptor';
import { languageInterceptor } from '@core/interceptors/language.interceptor';
import { loadingInterceptor } from '@core/interceptors/loading.interceptor';
import { LANG_STORAGE_KEY, pickLanguage } from '@core/i18n/language.service';
import { TranslatedTitleStrategy } from '@core/i18n/translated-title.strategy';

registerLocaleData(localePt);
registerLocaleData(localeEn);

// Translation JSON files are not content-hashed like the JS bundles, so browsers
// (and proxies/IIS) can serve a stale copy after a deploy that added new keys —
// which shows raw keys like "register.title". Append a per-load token so each app
// load fetches the current files. The files are tiny, so the extra fetch is cheap.
const I18N_VERSION = Date.now();

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // Route titles are i18n keys: "<page> · <brand>", re-applied on a language switch.
    { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
    provideHttpClient(
      withInterceptors([
        authInterceptor,
        groupInterceptor,
        languageInterceptor,
        errorInterceptor,
        loadingInterceptor,
      ]),
    ),
    provideTranslateService({
      loader: provideTranslateHttpLoader({
        prefix: '/i18n/',
        suffix: `.json?v=${I18N_VERSION}`,
        useHttpBackend: true,
      }),
      fallbackLang: 'en-US',
    }),
    // The startup language, detected as LanguageService.init() does. Dates do not depend on it:
    // they go through the localDate pipe, which follows the language as it changes.
    {
      provide: LOCALE_ID,
      useFactory: () => pickLanguage(navigator.language, localStorage.getItem(LANG_STORAGE_KEY)),
    },
    // Lucide icons used across the UI, registered by lower-kebab-case name and
    // rendered through the <app-icon name="..."> wrapper.
    provideLucideIcons(
      LucideArrowDown,
      LucideArrowLeft,
      LucideArrowLeftRight,
      LucideArrowRight,
      LucideArrowUp,
      LucideBan,
      LucideCalculator,
      LucideCalendarDays,
      LucideChartColumn,
      LucideCheck,
      LucideChevronDown,
      LucideChevronLeft,
      LucideChevronRight,
      LucideCircle,
      LucideCircleCheck,
      LucideClipboardList,
      LucideClock,
      LucideDownload,
      LucideEllipsis,
      LucideExternalLink,
      LucideEye,
      LucideEyeOff,
      LucideFilePen,
      LucideFlag,
      LucideHourglass,
      LucideHouse,
      LucideInbox,
      LucideLink,
      LucideList,
      LucideLock,
      LucideLockOpen,
      LucideLogOut,
      LucideMail,
      LucideMoon,
      LucidePencil,
      LucidePlane,
      LucidePlay,
      LucidePlus,
      LucideRefreshCw,
      LucideSave,
      LucideScrollText,
      LucideSearch,
      LucideSettings,
      LucideShield,
      LucideShuffle,
      LucideStar,
      LucideSun,
      LucideTag,
      LucideTarget,
      LucideTriangleAlert,
      LucideTrophy,
      LucideUnlink,
      LucideUser,
      LucideUsers,
      LucideX,
      LucideCopy,
      LucideGoal,
      LucideImage,
      LucideLanguages,
      LucideLightbulb,
      LucideReceipt,
      LucideTimer,
      LucideTrash2,
      LucideUndo2,
    ),
  ],
};
