/** The four areas of the admin menu. */
export type AdminArea = 'panel' | 'rounds' | 'participants' | 'settings';

const PARTICIPANTS = ['/admin/participants', '/admin/registration-requests', '/admin/ocr-aliases'];

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + '/');

/**
 * Which menu area a route path belongs to. The menu has four entries but the admin has
 * many more pages, so the active entry is derived from the path rather than from one
 * link prefix: people and their requests/aliases are "participants", season setup
 * (seasons, scoring, teams, audit) is "settings".
 */
export function adminAreaOf(path: string): AdminArea {
  // Checked first: /admin/rounds/:id/audit is a round page, not the audit log.
  if (under(path, '/admin/rounds')) {
    return 'rounds';
  }
  if (PARTICIPANTS.some((p) => under(path, p))) {
    return 'participants';
  }
  return under(path, '/admin') && path !== '/admin' ? 'settings' : 'panel';
}
