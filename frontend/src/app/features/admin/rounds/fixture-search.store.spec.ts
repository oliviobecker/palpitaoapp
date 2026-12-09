import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { environment } from '@env/environment';
import { SKIP_ERROR_TOAST } from '@core/interceptors/http-context';
import { FixtureSearchStore, isRangeInvalid } from './fixture-search.store';

const SEARCH_URL = `${environment.apiBaseUrl}/admin/fixtures/search`;
const WEEKS = { start: '2026-07-27', end: '2026-09-06' };
/** Noon UTC: the same calendar day in any timezone the tests run in. */
const fx = (externalId: string, day: string) => ({
  externalId,
  homeTeamName: 'Arsenal',
  awayTeamName: 'Chelsea',
  startsAt: `${day}T12:00:00Z`,
});

describe('FixtureSearchStore', () => {
  let store: FixtureSearchStore;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [FixtureSearchStore, provideHttpClient(), provideHttpClientTesting()],
    });
    store = TestBed.inject(FixtureSearchStore);
    http = TestBed.inject(HttpTestingController);
    store.setScope({ roundId: 'r1' });
  });

  it('fetches whole days once, silently, scoped as asked', () => {
    store.ensureLoaded(WEEKS);
    expect(store.searching()).toBe(true);

    const req = http.expectOne(SEARCH_URL);
    expect(req.request.body).toEqual({
      startDate: '2026-07-27T00:00:00',
      endDate: '2026-09-06T23:59:59',
      roundId: 'r1',
    });
    expect(req.request.context.get(SKIP_ERROR_TOAST)).toBe(true);
    req.flush({ fixtures: [fx('a', '2026-08-15')], source: 'OneFootball' });

    expect(store.pool().map((f) => f.externalId)).toEqual(['a']);
    expect(store.source()).toBe('OneFootball');
    expect(store.searching()).toBe(false);

    // Days already fetched are not asked again.
    store.ensureLoaded({ start: '2026-08-01', end: '2026-08-31' });
    http.expectNone(SEARCH_URL);
  });

  it('turns a chosen period into the picker list without another request', () => {
    store.ensureLoaded(WEEKS);
    http.expectOne(SEARCH_URL).flush({
      fixtures: [fx('a', '2026-08-15'), fx('b', '2026-08-16'), fx('c', '2026-08-22')],
      source: 'OneFootball',
    });

    store.select({ start: '2026-08-15', end: '2026-08-16' });
    http.expectNone(SEARCH_URL);

    expect(store.fixtures().map((f) => f.externalId)).toEqual(['a', 'b']);
    expect(store.searched()).toBe(true);
  });

  it('fetches the whole month of a period outside the pool, once, then shows it', () => {
    store.select({ start: '2026-10-03', end: '2026-10-04' });
    expect(store.searched()).toBe(false);
    // The calendar asking for the same weeks meanwhile doesn't fetch them twice.
    store.ensureLoaded({ start: '2026-09-28', end: '2026-11-01' });

    const req = http.expectOne(SEARCH_URL);
    expect(req.request.body).toMatchObject({
      startDate: '2026-09-28T00:00:00',
      endDate: '2026-11-01T23:59:59',
    });
    req.flush({ fixtures: [fx('z', '2026-10-03')], source: 'OneFootball' });

    expect(store.fixtures().map((f) => f.externalId)).toEqual(['z']);
    expect(store.searched()).toBe(true);
  });

  it('starts over for another scope, and after a reset', () => {
    store.ensureLoaded(WEEKS);
    http.expectOne(SEARCH_URL).flush({ fixtures: [fx('a', '2026-08-15')], source: 'X' });

    store.setScope({ seasonId: 's2' });
    expect(store.pool()).toEqual([]);
    store.ensureLoaded(WEEKS);
    expect(http.expectOne(SEARCH_URL).request.body).toMatchObject({ seasonId: 's2' });

    store.reset();
    store.ensureLoaded(WEEKS);
    http.expectOne(SEARCH_URL);
  });

  it('flags a failed fetch so the page can offer the manual route', () => {
    store.ensureLoaded(WEEKS);
    http.expectOne(SEARCH_URL).flush(null, { status: 422, statusText: 'Unprocessable' });

    expect([store.searchError(), store.searching()]).toEqual([true, false]);
  });

  it('calls a backwards range invalid, and only once both dates are set', () => {
    expect(isRangeInvalid('2026-08-07', '2026-08-01')).toBe(true);
    expect(isRangeInvalid('2026-08-01', '2026-08-07')).toBe(false);
    expect(isRangeInvalid('2026-08-07', '')).toBe(false);
  });
});
