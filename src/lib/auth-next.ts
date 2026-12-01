import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, userFromToken, can, type User } from './auth';

export async function currentUser(): Promise<User | null> {
  const c = await cookies();
  return userFromToken(c.get(SESSION_COOKIE)?.value);
}

export async function requireUser(need: 'admin' | 'manage' | 'staff', next = '/admin'): Promise<User> {
  const u = await currentUser();
  if (!u) redirect(`/admin/login?next=${encodeURIComponent(next)}`);
  if (!can(u, need)) redirect(u.role === 'interpreter' ? '/agenda' : '/admin');
  return u;
}
