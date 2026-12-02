import { NextResponse } from 'next/server';
import { afterResponse } from '@/lib/after-response';
import { createHold, ensureCheckout, BookingError } from '@/lib/booking';
import { bookingToken } from '@/lib/tokens';
import { sendRequestEmail } from '@/lib/email';
import { raiseAlert } from '@/lib/alerts';
import { notifyNewRequest } from '@/lib/notify-booking';
import { rateLimit, clientIp } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';

/**
 * Crea la retención atómica (o la solicitud, en modo solicitud) y, si se paga al reservar, abre Stripe Checkout. Repetir la petición con el mismo attemptKey
 * (doble clic, reintento tras error) devuelve la misma reserva y la misma sesión.
 */
export async function POST(req: Request) {
  if (!rateLimit('bk:' + clientIp(req), 20, 10 * 60_000)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'validation' }, { status: 400 });
  }
  try {
    const { booking, reused } = await createHold(body);
    const token = bookingToken(booking.id);
    // Modo solicitud: no se cobra ahora. Se envía el acuse (idempotente) y se muestra la pantalla de solicitud recibida.
    // El aviso al móvil y el email se envían después de responder: si tardan o fallan, la familia ve igualmente
    // «Pre-reserva hecha» y la pre-reserva ya está guardada.
    if (booking.status === 'requested') {
      const id = booking.id;
      await afterResponse(async () => {
        if (!reused) await notifyNewRequest(id).catch((e) => console.error('aviso_fallido', String(e?.message || e).slice(0, 160)));
        await sendRequestEmail(id, 'request_received').catch((e) =>
          raiseAlert('warning', 'email_failed', String(e?.message || e), id).catch(() => {}),
        );
      });
      return NextResponse.json({ token, status: 'requested' });
    }
    const co = await ensureCheckout(booking);
    if ('url' in co) return NextResponse.json({ token, checkoutUrl: co.url, status: 'pending' });
    if (co.error === 'not_pending') return NextResponse.json({ token, status: booking.status });
    return NextResponse.json({ token, error: 'payment_unavailable' }, { status: 502 });
  } catch (e) {
    if (e instanceof BookingError) return NextResponse.json({ error: e.code, details: e.details }, { status: e.status });
    console.error('booking_failed', (e as Error).message);
    return NextResponse.json({ error: 'generic' }, { status: 500 });
  }
}
