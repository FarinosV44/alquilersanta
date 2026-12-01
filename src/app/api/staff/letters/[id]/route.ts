import { cookies } from 'next/headers';
import { SESSION_COOKIE, userFromToken, canReadLetter, audit } from '@/lib/auth';
import { q1 } from '@/lib/db';
import { storage } from '@/lib/storage';

export const dynamic = 'force-dynamic';

/** Carta: solo dirección/coordinación o el intérprete asignado a la visita. Sin caché y con registro de acceso. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!/^[0-9a-f-]{36}$/.test(id) || !(await canReadLetter(user, id))) return new Response('No autorizado', { status: user ? 403 : 401 });
  const f = await q1<{ storage_key: string; mime: string; booking_id: string }>('select storage_key, mime, booking_id from letter_files where id=$1', [id]);
  if (!f) return new Response('No encontrada', { status: 404 });
  const data = await storage().get(f.storage_key);
  await audit(user!.id, 'view_letter', 'booking', f.booking_id, { letter: id });
  return new Response(new Uint8Array(data), { headers: { 'Content-Type': f.mime, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
}
