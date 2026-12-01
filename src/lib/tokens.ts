import crypto from 'node:crypto';
import { config } from './config';

/**
 * Token opaco de acceso a una reserva (página de estado, factura). HMAC del identificador con APP_SECRET:
 * no se guarda en claro, se puede reenviar por email en cualquier momento y se revoca rotando el secreto.
 */
function mac(id: string) {
  return crypto.createHmac('sha256', config.appSecret).update('booking:' + id).digest('base64url').slice(0, 32);
}

export function bookingToken(id: string) {
  return `${id}.${mac(id)}`;
}

export function verifyBookingToken(token: string): string | null {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})$/.exec(token || '');
  if (!m) return null;
  const expected = Buffer.from(mac(m[1]));
  const got = Buffer.from(m[2]);
  if (expected.length !== got.length || !crypto.timingSafeEqual(expected, got)) return null;
  return m[1];
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}
