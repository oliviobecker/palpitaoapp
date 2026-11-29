/** Pages reached straight from a menu: they get no back control. */
const ROOT_PATHS = [
  '/dashboard',
  '/rounds',
  '/standings',
  '/admin',
  '/admin/rounds',
  '/admin/participants',
  '/admin/registration-requests',
  '/admin/ocr-aliases',
  '/admin/settings',
];

export function isRootPath(path: string): boolean {
  return ROOT_PATHS.includes(path);
}

/**
 * Where "back" goes when there is no in-app history to return to (a deep link, or a
 * page opened in a new tab): one level up in the app's own hierarchy.
 */
export function parentPath(path: string): string {
  const adminRound = /^\/admin\/rounds\/([^/]+)(\/.+)?$/.exec(path);
  if (adminRound) {
    return adminRound[2] && adminRound[1] !== 'new'
      ? `/admin/rounds/${adminRound[1]}`
      : '/admin/rounds';
  }
  if (/^\/admin\/(seasons|scoring|teams|audit)(\/|$)/.test(path)) {
    return '/admin/settings';
  }
  if (path.startsWith('/admin/')) {
    return '/admin';
  }
  if (/^\/rounds\/[^/]+\/.+/.test(path)) {
    return '/rounds';
  }
  return '/dashboard';
}
