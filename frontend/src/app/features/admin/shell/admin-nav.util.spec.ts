import { adminAreaOf } from './admin-nav.util';

describe('adminAreaOf', () => {
  it('maps the admin home to the panel', () => {
    expect(adminAreaOf('/admin')).toBe('panel');
  });

  it('keeps every round page in rounds, including the round scoring audit', () => {
    expect(adminAreaOf('/admin/rounds')).toBe('rounds');
    expect(adminAreaOf('/admin/rounds/new')).toBe('rounds');
    expect(adminAreaOf('/admin/rounds/r1/audit')).toBe('rounds');
    expect(adminAreaOf('/admin/rounds/r1/import-predictions')).toBe('rounds');
  });

  it('groups people, requests and OCR aliases under participants', () => {
    expect(adminAreaOf('/admin/participants')).toBe('participants');
    expect(adminAreaOf('/admin/registration-requests')).toBe('participants');
    expect(adminAreaOf('/admin/ocr-aliases')).toBe('participants');
  });

  it('groups season setup under settings', () => {
    for (const path of ['settings', 'seasons', 'scoring', 'teams', 'audit']) {
      expect(adminAreaOf(`/admin/${path}`)).toBe('settings');
    }
  });
});
