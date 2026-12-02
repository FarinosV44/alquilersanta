import { currentUser } from './auth-next';
import { can } from './auth';

/** Solo administración y solo desde la propia web (evita que otra página suscriba o borre dispositivos). */
export async function adminFromRequest(req: Request) {
  const u = await currentUser();
  if (!u || !can(u, 'admin')) return null;
  const origin = req.headers.get('origin');
  if (req.method !== 'GET' && origin && new URL(origin).host !== (req.headers.get('x-forwarded-host') || req.headers.get('host'))) return null;
  return u;
}
