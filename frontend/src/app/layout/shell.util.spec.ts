import { isRootPath, parentPath } from './shell.util';

describe('isRootPath', () => {
  it('treats the tabs and the admin areas as roots', () => {
    for (const path of ['/dashboard', '/rounds', '/standings', '/admin', '/admin/rounds']) {
      expect(isRootPath(path)).toBe(true);
    }
    expect(isRootPath('/admin/participants')).toBe(true);
    expect(isRootPath('/admin/settings')).toBe(true);
  });

  it('gives every deeper page a back control', () => {
    expect(isRootPath('/rounds/r1/predictions')).toBe(false);
    expect(isRootPath('/admin/rounds/r1')).toBe(false);
    expect(isRootPath('/admin/seasons')).toBe(false);
  });
});

describe('parentPath', () => {
  it('sends a round sub-page to its round, and a round to the list', () => {
    expect(parentPath('/admin/rounds/r1/matches')).toBe('/admin/rounds/r1');
    expect(parentPath('/admin/rounds/r1')).toBe('/admin/rounds');
    expect(parentPath('/admin/rounds/new')).toBe('/admin/rounds');
  });

  it('sends the setup pages to settings', () => {
    expect(parentPath('/admin/seasons')).toBe('/admin/settings');
    expect(parentPath('/admin/audit')).toBe('/admin/settings');
  });

  it('sends a participant round page to the rounds list', () => {
    expect(parentPath('/rounds/r1/results')).toBe('/rounds');
  });

  it('falls back to the home of the area', () => {
    expect(parentPath('/admin/whatever')).toBe('/admin');
    expect(parentPath('/somewhere')).toBe('/dashboard');
  });
});
