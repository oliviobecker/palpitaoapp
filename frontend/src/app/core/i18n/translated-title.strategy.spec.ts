import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, TitleStrategy, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { TranslatedTitleStrategy } from './translated-title.strategy';

@Component({ template: '' })
class Blank {}

describe('TranslatedTitleStrategy', () => {
  let router: Router;
  let translate: TranslateService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        provideRouter([
          { path: 'rounds', component: Blank, title: 'rounds.title' },
          { path: 'login', component: Blank },
          { path: 'unknown', component: Blank, title: 'missing.key' },
        ]),
        { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
      ],
    });
    translate = TestBed.inject(TranslateService);
    translate.setTranslation('pt-BR', { app: { name: 'Palpitão' }, rounds: { title: 'Rodadas' } });
    translate.setTranslation('en-US', { app: { name: 'FanPicks' }, rounds: { title: 'Rounds' } });
    translate.use('pt-BR');
    router = TestBed.inject(Router);
  });

  it('shows "page · brand" on a titled route', async () => {
    await router.navigateByUrl('/rounds');
    expect(document.title).toBe('Rodadas · Palpitão');
  });

  it('shows the brand alone on a route without a title', async () => {
    await router.navigateByUrl('/rounds');
    await router.navigateByUrl('/login');
    expect(document.title).toBe('Palpitão');
  });

  it('re-applies the title when the language changes', async () => {
    await router.navigateByUrl('/rounds');
    translate.use('en-US');
    expect(document.title).toBe('Rounds · FanPicks');

    await router.navigateByUrl('/login');
    translate.use('pt-BR');
    expect(document.title).toBe('Palpitão');
  });

  it('falls back to the brand when the page key has no translation', async () => {
    await router.navigateByUrl('/unknown');
    expect(document.title).toBe('Palpitão');
  });

  it('keeps the current title while the translations have not loaded', async () => {
    document.title = 'Static';
    translate.use('fr-FR');
    await router.navigateByUrl('/rounds');
    expect(document.title).toBe('Static');
  });
});
