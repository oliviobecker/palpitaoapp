import { Signal, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';

/** Strips the query string and fragment from a router URL. */
export function pathOf(url: string): string {
  return url.split(/[?#]/)[0];
}

/**
 * The current route path (no query, no fragment) as a signal. Must be called in an
 * injection context. Navigation that only changes the query string emits the same path,
 * so consumers keyed on the path do not re-run.
 */
export function injectCurrentPath(): Signal<string> {
  const router = inject(Router);
  return toSignal(
    router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => pathOf(e.urlAfterRedirects)),
    ),
    { initialValue: pathOf(router.url) },
  );
}
