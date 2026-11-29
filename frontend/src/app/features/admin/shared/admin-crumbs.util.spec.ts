import { describe, expect, it } from 'vitest';
import { adminRoundCrumbs } from './admin-crumbs.util';

describe('adminRoundCrumbs', () => {
  it('links the rounds list, then the round by its label', () => {
    expect(adminRoundCrumbs('r1', { number: 10, part: 2 })).toEqual([
      { label: 'nav.rounds', link: '/admin/rounds' },
      { label: 'dashboard.round', suffix: '10.2', link: ['/admin/rounds', 'r1'] },
    ]);
  });

  it('links back to the tab the page was opened from', () => {
    expect(adminRoundCrumbs('r1', null, 'predictions')[1]).toEqual({
      label: 'dashboard.round',
      suffix: undefined,
      link: ['/admin/rounds', 'r1'],
      queryParams: { tab: 'predictions' },
    });
  });

  it('falls back to the bare word while the round is unknown', () => {
    expect(adminRoundCrumbs('r1', null)[1]).toEqual({
      label: 'dashboard.round',
      suffix: undefined,
      link: ['/admin/rounds', 'r1'],
    });
  });
});
