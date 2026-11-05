// どのパスにログインが必要か（docs/design.md 5.1.1）。hooks.server.ts から使う
const PUBLIC_PREFIXES = ['/auth/', '/_app/', '/icons/'];
const PUBLIC_PATHS = new Set(['/healthz', '/favicon.svg', '/favicon.png', '/manifest.webmanifest', '/robots.txt']);

export type Access = 'allow' | 'login' | 'unauthorized';

export function access(pathname: string, loggedIn: boolean): Access {
  if (loggedIn || PUBLIC_PATHS.has(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) return 'allow';
  return pathname === '/api' || pathname.startsWith('/api/') ? 'unauthorized' : 'login';
}
