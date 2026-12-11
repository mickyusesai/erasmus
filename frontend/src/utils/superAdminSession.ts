/**
 * The super-admin login as this browser keeps it. It lasts thirty days from signing in
 * (the server decides: SUPER_ADMIN_SESSION) or until "Sign Out".
 */
const KEY = 'super-admin-token';

export function superAdminToken(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function keepSuperAdminToken(token: string): void {
  localStorage.setItem(KEY, token);
}

export function forgetSuperAdminToken(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing kept, nothing to forget
  }
}

/** The moment a login ends, read from the token itself; null when that cannot be read */
export function sessionEnds(token: string | null): Date | null {
  const body = token?.split('.')[1];
  if (!body) return null;
  try {
    const base64 = body.replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
    return typeof exp === 'number' ? new Date(exp * 1000) : null;
  } catch {
    return null;
  }
}

/** True while this browser holds a login that has not run out */
export function hasSuperAdminSession(now: Date = new Date()): boolean {
  const ends = sessionEnds(superAdminToken());
  return !!ends && ends.getTime() > now.getTime();
}
