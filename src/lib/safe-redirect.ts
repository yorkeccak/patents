// "//", backslashes and control characters can all make a browser leave the site.
const UNSAFE = /\/\/|\\|\p{Cc}/u;
const MAX_DECODES = 5;

function isSafe(value: string): boolean {
  let current = value;
  for (let i = 0; i < MAX_DECODES; i++) {
    if (UNSAFE.test(current)) return false;
    const decoded = decodeURIComponent(current);
    if (decoded === current) return true;
    current = decoded;
  }
  return false;
}

/** Returns `next` as a same-site path, or "/" when it is anything else. */
export function getSafeRedirectPath(next: string | null, origin: string): string {
  if (!next?.startsWith('/')) return '/';

  try {
    if (!isSafe(next)) return '/';
    const url = new URL(next, origin);
    if (url.origin !== new URL(origin).origin) return '/';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    // Malformed percent-encoding or URL
    return '/';
  }
}
