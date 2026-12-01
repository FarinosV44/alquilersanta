import crypto from 'node:crypto';
import { q, q1 } from './db';
import { randomToken } from './tokens';
import { config } from './config';

export type Role = 'admin' | 'coordinator' | 'interpreter';
export type User = { id: string; email: string; name: string; phone: string | null; role: Role; active: boolean };

export const SESSION_COOKIE = 'pnc_staff';
const SESSION_HOURS = 12;

export function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(pw: string, stored: string) {
  const [alg, s, h] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const hash = crypto.scryptSync(pw, Buffer.from(s, 'base64'), 64, { N: 16384, r: 8, p: 1 });
  const exp = Buffer.from(h, 'base64');
  return exp.length === hash.length && crypto.timingSafeEqual(exp, hash);
}

const sha = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

export async function login(email: string, password: string) {
  const u = await q1<User & { password_hash: string }>('select * from users where email = $1', [email.trim().toLowerCase()]);
  if (!u || !u.active || !verifyPassword(password, u.password_hash)) return null;
  const token = randomToken(32);
  await q('insert into user_sessions(token_hash, user_id, expires_at) values ($1,$2,$3)', [
    sha(token),
    u.id,
    new Date(config.now().getTime() + SESSION_HOURS * 3600_000),
  ]);
  await audit(u.id, 'login', 'user', u.id);
  return { token, user: u };
}

export async function userFromToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const u = await q1<User>(
    `select u.id, u.email, u.name, u.phone, u.role, u.active from user_sessions s join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and u.active`,
    [sha(token)],
  );
  return u || null;
}

export async function logout(token: string | undefined) {
  if (token) await q('delete from user_sessions where token_hash = $1', [sha(token)]);
}

/** Revoca el acceso de una persona: desactiva y cierra todas sus sesiones. */
export async function revokeUser(userId: string, actor: string) {
  await q('update users set active = false where id = $1', [userId]);
  await q('delete from user_sessions where user_id = $1', [userId]);
  await audit(actor, 'revoke_user', 'user', userId);
}

export async function audit(userId: string | null, action: string, entity: string, entityId?: string | null, details: object = {}) {
  await q('insert into audit_log(user_id, action, entity, entity_id, details) values ($1,$2,$3,$4,$5)', [
    userId,
    action,
    entity,
    entityId ?? null,
    JSON.stringify(details),
  ]);
}

export function can(u: User | null, need: 'admin' | 'manage' | 'staff') {
  if (!u) return false;
  if (need === 'admin') return u.role === 'admin';
  if (need === 'manage') return u.role === 'admin' || u.role === 'coordinator';
  return true;
}

/** Acceso a la carta: dirección/coordinación o el intérprete asignado a esa visita pagada. */
export async function canReadLetter(u: User | null, letterId: string) {
  if (!u) return false;
  const r = await q1<{ assigned_user_id: string | null; status: string }>(
    'select b.assigned_user_id, b.status from letter_files lf join bookings b on b.id = lf.booking_id where lf.id = $1',
    [letterId],
  );
  if (!r) return false;
  if (can(u, 'manage')) return true;
  return u.role === 'interpreter' && r.assigned_user_id === u.id && ['paid', 'needs_review'].includes(r.status);
}
