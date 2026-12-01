import { NextResponse } from 'next/server';
import { createHold, ensureCheckout, BookingError } from '@/lib/booking';
import { bookingToken } from '@/lib/tokens';
import { rateLimit, clientIp } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';

/**
 * Crea la retención atómica y abre Stripe Checkout. Repetir la petición con el mismo attemptKey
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
    const { booking } = await createHold(body);
    const token = bookingToken(booking.id);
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
